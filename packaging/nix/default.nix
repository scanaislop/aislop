{ pkgs ? import <nixpkgs> {} }:
pkgs.callPackage ./package.nix { aislopNpmRoot = ../container; }
