// The same binary serves both portable commands beside the packaged node_modules.
package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func launch() error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	executable, err = filepath.EvalSymlinks(executable)
	if err != nil {
		return err
	}
	script := "cli.js"
	if strings.EqualFold(filepath.Base(executable), "aislop-mcp.exe") {
		script = "mcp.js"
	}
	entry := filepath.Join(filepath.Dir(executable), "node_modules", "aislop", "dist", script)
	cmd := exec.Command("node", append([]string{entry}, os.Args[1:]...)...)
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	return cmd.Run()
}

func main() {
	if err := launch(); err != nil {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			os.Exit(exit.ExitCode())
		}
		fmt.Fprintln(os.Stderr, "aislop requires Node.js 20+ on PATH:", err)
		os.Exit(1)
	}
}
