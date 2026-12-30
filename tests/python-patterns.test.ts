import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { detectDuplicateRequirements } from "../src/engines/ai-slop/duplicate-requirements.js";
import { detectSwallowedExceptions } from "../src/engines/ai-slop/exceptions.js";
import { detectPythonPatterns } from "../src/engines/ai-slop/python-patterns.js";
import type { EngineContext } from "../src/engines/types.js";

let tmpDir: string;

const writeFile = (relative: string, content: string): void => {
	const absolute = path.join(tmpDir, relative);
	fs.mkdirSync(path.dirname(absolute), { recursive: true });
	fs.writeFileSync(absolute, content);
};

const buildContext = (): EngineContext => ({
	rootDirectory: tmpDir,
	languages: ["python"],
	frameworks: [],
	installedTools: {},
	config: {
		quality: { maxFunctionLoc: 80, maxFileLoc: 400, maxNesting: 5, maxParams: 6 },
		security: { audit: false, auditTimeout: 0 },
		lint: { typecheck: false },
	},
});

beforeEach(() => {
	tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "aislop-py-patterns-"));
});

afterEach(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("python: bare-except", () => {
	it("flags `except:` with no exception class", async () => {
		writeFile("src/risky.py", ["try:", "    do_something()", "except:", "    pass", ""].join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-bare-except");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(3);
	});

	it("does NOT flag `except ValueError:` or `except (A, B):`", async () => {
		writeFile(
			"src/clean.py",
			[
				"try:",
				"    do_something()",
				"except ValueError:",
				"    handle()",
				"except (KeyError, IndexError) as e:",
				"    log(e)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-bare-except");
		expect(matches).toEqual([]);
	});
});

describe("python: broad-except with silent body", () => {
	it("flags `except Exception: pass`", async () => {
		writeFile(
			"src/swallow.py",
			["try:", "    do_thing()", "except Exception:", "    pass", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-broad-except");
		expect(matches).toHaveLength(1);
	});

	it("does NOT flag `except Exception:` with a real handler", async () => {
		writeFile(
			"src/handle.py",
			[
				"import logging",
				"log = logging.getLogger(__name__)",
				"try:",
				"    do_thing()",
				"except Exception as e:",
				"    log.error('failed', exc_info=e)",
				"    raise",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-broad-except");
		expect(matches).toEqual([]);
	});
});

describe("python: mutable-default-arg", () => {
	it("flags `def f(items=[])`", async () => {
		writeFile(
			"src/bug.py",
			["def append_to(items=[]):", "    items.append(1)", "    return items", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(1);
	});

	it("flags `def f(opts={})` and `def f(s=set())`", async () => {
		writeFile(
			"src/multi.py",
			[
				"def use_dict(opts={}):",
				"    return opts",
				"def use_set(s=set()):",
				"    return s",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(2);
	});

	it("does NOT flag `=None` or immutable defaults", async () => {
		writeFile(
			"src/safe.py",
			["def f(x=None, y=0, z='', flag=True):", "    return (x, y, z, flag)", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toEqual([]);
	});

	it("handles a multi-line signature with mutable default in the middle", async () => {
		writeFile(
			"src/multi-line.py",
			[
				"def long_signature(",
				"    a: int,",
				"    b: str = '',",
				"    c: list = [],",
				"    d: bool = True,",
				"):",
				"    return (a, b, c, d)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
	});

	it("does NOT flag `default={}` inside a FastAPI Body()/Query() marker (a fresh value per request)", async () => {
		writeFile(
			"src/routes.py",
			[
				"@router.delete('/server/lock')",
				"async def api_delete_server_lock(payload: dict = Body(default={})):",
				"    return payload",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toEqual([]);
	});

	it("still flags a real mutable default alongside an unrelated FastAPI marker param", async () => {
		writeFile(
			"src/routes-mixed.py",
			[
				"async def api_thing(payload: dict = Body(default={}), items=[]):",
				"    return (payload, items)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
	});

	it("does NOT flag a keyword argument inside any call expression, only bare defaults", async () => {
		writeFile(
			"src/cli_options.py",
			[
				"def configure(tags: list = typer.Option(default=[]), retries: int = 3):",
				"    return (tags, retries)",
				"",
				"def build(session = ClientFactory(headers={}, pool=[])):",
				"    return session",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toEqual([]);
	});

	it("skips call-wrapped keyword arguments across a multi-line signature but flags its bare default", async () => {
		writeFile(
			"src/multi_line.py",
			[
				"def handler(",
				"    payload: dict = Body(",
				"        default={},",
				"    ),",
				"    seen=[],",
				"):",
				"    return (payload, seen)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
		expect(matches[0]?.message).toContain("seen=[]");
	});

	it("still flags a bare mutable default after a string default containing an open parenthesis", async () => {
		writeFile(
			"src/string_paren.py",
			['def f(pattern="(", cache={}):', "    return (pattern, cache)", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
		expect(matches[0]?.message).toContain("cache={}");
	});

	it("does NOT flag a wrapped keyword argument after a string containing a close parenthesis", async () => {
		writeFile(
			"src/string_close_paren.py",
			['def g(payload: dict = Body(sep=")", default={})):', "    return payload", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toEqual([]);
	});

	it("does NOT flag mutable-default-shaped text inside a string default", async () => {
		writeFile(
			"src/string_lookalike.py",
			['def h(doc="use cache={} to reset"):', "    return doc", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toEqual([]);
	});

	it("still flags a bare default after an f-string nesting a same-quote string with an open parenthesis", async () => {
		writeFile(
			"src/fstring_nested_open_paren.py",
			[
				'def f(label=f"{lookup("(")}", cache={}):',
				"    return (label, cache)",
				"",
				"def later(seen=[]):",
				"    return seen",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(2);
		expect(matches[0]?.message).toContain("cache={}");
		expect(matches[1]?.message).toContain("seen=[]");
	});

	it("does NOT flag a wrapped keyword argument after an f-string nesting a same-quote string with a close parenthesis", async () => {
		writeFile(
			"src/fstring_nested_close_paren.py",
			[
				'def g(sep=f"{quote(")")}", payload: dict = Body(default={})):',
				"    return (sep, payload)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toEqual([]);
	});

	it("still flags a bare default after an f-string whose format spec nests a replacement field", async () => {
		writeFile(
			"src/fstring_format_spec.py",
			[
				'def h(width=8, label=f"{value:>{width}}", cache={}):',
				"    return (width, label, cache)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
		expect(matches[0]?.message).toContain("cache={}");
	});

	it("still flags a bare default when a trailing comment in the signature contains a parenthesis", async () => {
		writeFile(
			"src/comment_paren.py",
			["def handler(  # builds ( tuples", "    seen=[],", "):", "    return seen", ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-mutable-default");
		expect(matches).toHaveLength(1);
		expect(matches[0]?.message).toContain("seen=[]");
	});
});

describe("python: print-debug", () => {
	it("flags `print(...)` in a regular module", async () => {
		writeFile(
			"src/foo.py",
			["def reconcile(orders):", "    print('debug', len(orders))", "    return orders", ""].join(
				"\n",
			),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toHaveLength(1);
	});

	it("does NOT flag `print()` in test files", async () => {
		writeFile(
			"tests/test_foo.py",
			["def test_thing():", "    print('debugging')", "    assert True", ""].join("\n"),
		);
		writeFile(
			"src/foo_test.py",
			["def test_other():", "    print('also debugging')", "", ""].join("\n"),
		);
		writeFile("conftest.py", ["print('conftest hint')", ""].join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("does NOT flag `print()` in __main__.py / manage.py / setup.py", async () => {
		writeFile("__main__.py", ["print('cli output')", ""].join("\n"));
		writeFile("manage.py", ["print('django mgmt')", ""].join("\n"));
		writeFile("setup.py", ["print('setup output')", ""].join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it('does NOT flag `print()` in files containing `if __name__ == "__main__":` (CLI-script idiom)', async () => {
		writeFile(
			"src/help.py",
			[
				"def main():",
				"    print('debug-style output')",
				"",
				"if __name__ == '__main__':",
				"    main()",
				"",
			].join("\n"),
		);
		writeFile(
			"src/certs.py",
			[
				"from certifi import where",
				"",
				"if __name__ == '__main__':",
				"    print(where())",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("does NOT flag `print()` in files under scripts/ / bin/ / .github/ directories", async () => {
		writeFile("scripts/seed-db.py", ["print('seeding')", ""].join("\n"));
		writeFile("bin/migrate.py", ["print('migrating')", ""].join("\n"));
		writeFile(".github/workflows/release-notes.py", ["print('release notes')", ""].join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("does NOT flag `print()` in docs / docs_src / examples / action directories", async () => {
		writeFile("docs/conf.py", ["print('built docs')", ""].join("\n"));
		writeFile(
			"docs_src/python_types/tutorial001.py",
			["print('this is a tutorial')", ""].join("\n"),
		);
		writeFile("examples/quickstart.py", ["print('hello world')", ""].join("\n"));
		writeFile("action/main.py", ["print('GH action log')", ""].join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("does NOT flag `print()` in files named tutorial*.py", async () => {
		writeFile("src/some_path/tutorial_intro.py", ["print('tutorial output')", ""].join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("does NOT flag `print()` inside a triple-quoted docstring", async () => {
		writeFile(
			"src/lib.py",
			[
				"def fetch(url: str) -> dict:",
				'    """Fetch JSON from a URL.',
				"",
				"    Example:",
				"        data = fetch('https://api.example.com')",
				"        print(data)",
				'    """',
				"    return {}",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("does NOT flag print-shaped lines inside an assigned triple-quoted template string", async () => {
		writeFile(
			"src/template.py",
			['SCRIPT_TEMPLATE = """', "print('hello from the generated script')", '"""', ""].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toEqual([]);
	});

	it("STILL flags `print()` outside the docstring even when other prints are inside", async () => {
		writeFile(
			"src/mixed.py",
			[
				"def fetch(url: str) -> dict:",
				'    """Fetch.',
				"        print('inside docstring')",
				'    """',
				"    print('this is real code')",
				"    return {}",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(5);
	});
});

describe("python: SCBench-inspired verbosity patterns", () => {
	it("flags `range(len(...))` loops", async () => {
		writeFile(
			"src/range_len.py",
			[
				"def names(users):",
				"    out = []",
				"    for i in range(len(users)):",
				"        out.append(users[i].name)",
				"    return out",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-range-len-loop");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(3);
		expect(matches[0].severity).toBe("info");
	});

	it("does NOT flag direct iteration or enumerate", async () => {
		writeFile(
			"src/iterate.py",
			[
				"def names(users):",
				"    for user in users:",
				"        yield user.name",
				"",
				"def indexed(users):",
				"    for i, user in enumerate(users):",
				"        yield i, user.name",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-range-len-loop");
		expect(matches).toEqual([]);
	});

	it("flags chained `.get(..., {})` fallback lookups", async () => {
		writeFile(
			"src/config.py",
			[
				"def timeout(config):",
				"    return config.get('service', {}).get('http', {}).get('timeout', 30)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-chained-dict-get");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(2);
	});

	it("does NOT flag explicit nested lookup steps", async () => {
		writeFile(
			"src/config_clean.py",
			[
				"def timeout(config):",
				"    service = config.get('service')",
				"    if service is None:",
				"        return 30",
				"    http = service.get('http')",
				"    if http is None:",
				"        return 30",
				"    return http.get('timeout', 30)",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-chained-dict-get");
		expect(matches).toEqual([]);
	});

	it("flags repeated selector dispatch ladders", async () => {
		writeFile(
			"src/selector.py",
			[
				"def normalize(selector, node):",
				"    if selector == 'string_literal':",
				"        return node.kind in ('string', 'raw_string')",
				"    elif selector == 'numeric_literal':",
				"        return node.kind in ('number', 'integer', 'float')",
				"    elif selector == 'boolean_literal':",
				"        return node.kind in ('true', 'false')",
				"    elif selector == 'null_literal':",
				"        return node.kind in ('null', 'none')",
				"    return False",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-repetitive-dispatch");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(2);
	});

	it("flags repeated isinstance ladders", async () => {
		writeFile(
			"src/types.py",
			[
				"def encode(value):",
				"    if isinstance(value, str):",
				"        return value",
				"    elif isinstance(value, int):",
				"        return str(value)",
				"    elif isinstance(value, float):",
				"        return str(value)",
				"    elif isinstance(value, bool):",
				"        return 'true' if value else 'false'",
				"    return ''",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		const matches = diagnostics.filter((d) => d.rule === "ai-slop/python-isinstance-ladder");
		expect(matches).toHaveLength(1);
		expect(matches[0].line).toBe(2);
	});

	it("does NOT flag short branch ladders", async () => {
		writeFile(
			"src/short.py",
			[
				"def encode(value):",
				"    if isinstance(value, str):",
				"        return value",
				"    elif isinstance(value, int):",
				"        return str(value)",
				"    return ''",
				"",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		expect(diagnostics.filter((d) => d.rule === "ai-slop/python-isinstance-ladder")).toEqual([]);
		expect(diagnostics.filter((d) => d.rule === "ai-slop/python-repetitive-dispatch")).toEqual([]);
	});
});

describe("Python issue #526", () => {
	it("reports only the real executable statement", async () => {
		writeFile(
			"pkg/mod.py",
			'def is_quote(line):\n    return line[:3] == \'"""\'\n\n\ndef report(value):\n    print("debug", value)\n    return value\n\n\ndef helper():\n    """Show it.\n\n    print(value)\n    """\n    return None\n',
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		expect(
			diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug").map((d) => d.line),
		).toEqual([6]);
	});
});

describe("Python issue #527", () => {
	it("reports only the real executable statement", async () => {
		writeFile(
			"pkg/mod.py",
			'TEMPLATE = """\ntry:\n    run()\nexcept:\n    pass\n"""\n\n\ndef doc():\n    """Example::\n\n        try:\n            run()\n        except:\n            pass\n    """\n    return TEMPLATE\n\n\ndef reraise():\n    try:\n        doc()\n    except:\n        cleanup()\n        raise\n\n\ndef cleanup():\n    return None\n',
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		expect(
			diagnostics.filter((d) => d.rule === "ai-slop/python-bare-except").map((d) => d.line),
		).toEqual([23]);
	});
});

describe("Python quote boundaries", () => {
	it.each([
		["comment delimiter", '# """'],
		["single quoted delimiter", 'marker = \'"""\''],
		["double quoted delimiter", "marker = \"'''\""],
		["escaped ordinary quote", "marker = 'it\\'s \"\"\" text'"],
		["closed inline literal then comment", 'marker = """ok""" # """'],
		["two triple literals", 'first = """ok"""; second = \'\'\'\nprint("template")\n\'\'\''],
		["escaped triple close", 'template = """example \\"""\nprint("template")\n"""'],
		["continued ordinary string", 'marker = \'\\\n"""\''],
	])("keeps code visible after %s", async (_name, prefix) => {
		const lines = [...prefix.split("\n"), "print('real')", '"""Example', "print('text')", '"""'];
		writeFile("pkg/quotes.py", lines.join("\n"));
		const diagnostics = await detectPythonPatterns(buildContext());
		expect(
			diagnostics.filter((d) => d.rule === "ai-slop/python-print-debug").map((d) => d.line),
		).toEqual([prefix.split("\n").length + 1]);
	});
	it.each(["Exception", "BaseException"])("ignores %s handlers in strings", async (exception) => {
		writeFile(
			"pkg/template.py",
			[
				'TEMPLATE = """',
				"try:",
				"    run()",
				`except ${exception}:`,
				"    pass",
				'"""',
				"try:",
				"    run()",
				`except ${exception}:`,
				"    pass",
			].join("\n"),
		);
		const diagnostics = await detectPythonPatterns(buildContext());
		expect(
			diagnostics.filter((d) => d.rule === "ai-slop/python-broad-except").map((d) => d.line),
		).toEqual([9]);
	});
});

describe("Python swallowed exceptions in strings", () => {
	it.each([
		["except:", "pass"],
		["except Exception:", "pass"],
		["except:", "print(error)"],
		["except Exception:", "print(error)"],
	])("reports only the real %s with %s", async (handler, body) => {
		writeFile(
			"pkg/handlers.py",
			[
				`marker = '"""'`,
				'TEMPLATE = """',
				"try:",
				"    run()",
				handler,
				`    ${body}`,
				'"""',
				"def doc():",
				'    """Example',
				"    try:",
				"        run()",
				`    ${handler}`,
				`        ${body}`,
				'    """',
				"try:",
				"    run()",
				handler,
				`    ${body}`,
			].join("\n"),
		);
		const diagnostics = await detectSwallowedExceptions(buildContext());
		expect(diagnostics.map((d) => d.line)).toEqual([17]);
	});
});

describe("unreachable Python statements", () => {
	it("reports the first statement following an exit in the same suite", async () => {
		writeFile(
			"sample.py",
			[
				"def train(args):",
				"    if args:",
				"        return args",
				"    return",
				"    # legacy training path",
				"    import math",
				"    train(math.pi)",
				"def other():",
				"    try:",
				"        raise ValueError",
				"    finally:",
				"        clean()",
				"    for i in items:",
				"        continue",
				"        consume(i)",
			].join("\n"),
		);
		const findings = await detectPythonPatterns(buildContext());
		expect(
			findings.filter((d) => d.rule === "ai-slop/unreachable-code").map((d) => d.line),
		).toEqual([6, 15]);
	});

	it("ignores text examples and multiline return expressions", async () => {
		writeFile(
			"sample.py",
			[
				'example = """',
				"    return",
				"    unreachable()",
				'"""',
				"def fetch():",
				"    return (",
				"        do_work()",
				"    )",
			].join("\n"),
		);
		const findings = await detectPythonPatterns(buildContext());
		expect(findings.some((d) => d.rule === "ai-slop/unreachable-code")).toBe(false);
	});
});

it("compares simple requirements only within the selected file", () => {
	writeFile(
		"requirements.txt",
		[
			"pkg==1.0",
			"pkg==1.0",
			"pkg==1.0; python_version < '3.10'",
			"pkg==2.0",
			"pkg[extra]==1.0",
			"-r base.txt",
			"pkg==1.0 \\",
			"    --hash=sha256:123",
		].join("\n"),
	);
	writeFile("requirements-dev.txt", "pkg==1.0\n");
	const findings = detectDuplicateRequirements(buildContext());
	expect(findings).toMatchObject([
		{
			rule: "ai-slop/duplicate-requirement",
			line: 2,
			filePath: "requirements.txt",
			fixable: false,
		},
	]);
});

it("distinguishes JSON receipts and multiline diagnostics from debug prints", async () => {
	writeFile(
		"commands.py",
		[
			"import sys, json",
			"def emit_receipt():",
			`    print('{"deleted": 1}')`,
			"    print(json.dumps({'deleted': 1}))",
			"    print(",
			"        'error: input rejected)',  # )",
			"        file=sys.stderr,",
			"    )",
			"    print('DEBUG: reached the transformation')",
			"    print('{invalid}')",
			"    print('debug, file=sys.stderr)')",
			"    print(format_message(value, file=sys.stderr))",
			"    print(json.dumps(data), 'DEBUG')",
		].join("\n"),
	);
	const findings = await detectPythonPatterns(buildContext());
	expect(
		findings.filter((d) => d.rule === "ai-slop/python-print-debug").map((d) => d.line),
	).toEqual([9, 10, 11, 12, 13]);
});

it("keeps debug output visible in command modules and recognizes local stream bindings", async () => {
	writeFile("src/cli_commands/run.py", "print('ready')\nprint('DEBUG: leftover')\n");
	writeFile(
		"src/worker.py",
		[
			"def emit(out):",
			"    out = out or sys.stdout",
			"    print('ready', file=out)",
			"    print('DEBUG: raw', file=out)",
			"    out = buffer",
			"    print('value', file=out)",
			"def run(out):",
			"    print('value', file=out)",
		].join("\n"),
	);
	const diagnostics = await detectPythonPatterns(buildContext());
	expect(
		diagnostics
			.filter((d) => d.rule === "ai-slop/python-print-debug")
			.map((d) => [d.filePath, d.line])
			.sort(),
	).toEqual([
		["src/cli_commands/run.py", 2],
		["src/worker.py", 4],
		["src/worker.py", 6],
		["src/worker.py", 8],
	]);
});
