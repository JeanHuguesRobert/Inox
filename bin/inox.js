#!/usr/bin/env node
/*
 * bin/inox.js — Inox CLI launcher (ESM)
 *
 *   inox              minimal REPL (bootstrap + forth core)
 *   inox file.nox     Run script (sync, minimal core, exits after)
 *   inox -e "code"    Eval one-liner (sync)
 *   inox --version
 *   inox --help
 *
 * For the full l9+stdlib (WIP/buggy): INOX_WITH_L9=1 inox ...
 *
 * This thin launcher chdirs to the package root (so lib/*.nox resolve)
 * then uses the public API. For the lowest-level sync CLI behaviour you can
 * also invoke directly: node builds/inox.js file.nox
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname( fileURLToPath( import.meta.url ) );
const args = process.argv.slice( 2 );

function has_flag( name ) { return args.includes( name ); }
function flag_value( name ) {
  const i = args.indexOf( name );
  return (i >= 0 && i + 1 < args.length) ? args[ i + 1 ] : null;
}

if ( has_flag( "--help" ) || has_flag( "-h" ) ) {
  process.stdout.write(
`Usage: inox [options] [file.nox | -e CODE]

  inox                 Start minimal REPL (core only, no l9).
  inox file.nox        Run the .nox script to completion (synchronous).
  inox -e "code"       Evaluate code then exit.
  inox --async -e "100 l9 .sleep 42 out"
                       Run a compiled expression with host events and L9.
  inox --async [--entry NAME] file.nox
                       Compile definitions, run NAME (default main), join Tasks.
  inox --version
  inox --help

Async source initialization is synchronous; put suspending code in the entry.
Timeout is cooperative: it is observed at scheduler boundaries.

Environment:
  INOX_WITH_L9=1       Try full bootstrap (l9.nox + stdlib; currently crashes).
  INOX_L9_FILE=foo.nox With WITH_L9: load custom l9 file instead (for
                       selective testing of e.g. class hierarchy building
                       by providing a minimal .nox containing only the
                       relevant prefix + class{ sections; bypasses full l9).
  INOX_TEST=1          Legacy alias for minimal + default to lib/test.nox.
  INOX_VERBOSE=1       Do not suppress bootstrap traces.
`);
  process.exit( 0 );
}

if ( has_flag( "--version" ) || has_flag( "-v" ) ) {
  const pkgPath = path.join( __dirname, "..", "package.json" );
  const pkg = JSON.parse( fs.readFileSync( pkgPath, "utf8" ) );
  process.stdout.write( "inox " + (pkg.version || "0.4.0") + " (minimal CLI)\n" );
  process.exit( 0 );
}

const expr = flag_value( "-e" ) ?? flag_value( "--eval" );
const async_mode = has_flag( "--async" );
const entry_arg = flag_value( "--entry" );
const file_arg = args.find( ( a, i ) => !a.startsWith( "-" ) && !["-e","--eval","--entry"].includes( args[ i - 1 ] ) );
const file_abs = file_arg ? path.resolve( file_arg ) : null;
if ( async_mode ) {
  if ( (expr === null && !file_abs) || (expr !== null && file_abs) ||
       (has_flag("--entry") && !/^[A-Za-z][A-Za-z0-9-]*$/.test(entry_arg ?? "")) ) {
    console.error("Use --async with -e CODE or a file and an optional --entry NAME");
    process.exit(1);
  }
  process.env.INOX_WITH_L9 = "1";
} else if (has_flag("--entry")) {
  console.error("--entry requires --async");
  process.exit(1);
}

// Suppress bootstrap banner unless verbose.
let original_write;
if ( ! process.env.INOX_VERBOSE ) {
  original_write = process.stdout.write.bind( process.stdout );
  process.stdout.write = () => true;
}

// Must chdir so that eval_file("lib/xxx.nox") inside the runtime finds them.
const project_root = path.join( __dirname, ".." );
process.chdir( project_root );

// Dynamic import because builds/inox.js is ESM (package "type":"module").
// On Windows absolute paths for import() must be file:// URLs.
const { inox } = await import( pathToFileURL( path.join( project_root, "builds", "inox.js" ) ).href );

if ( original_write ) {
  process.stdout.write = original_write;
}

const I = inox();

if ( async_mode ) {
  const {createCompiledHostRunner} = await import("../experiments/javascript-inox/host-vm.mjs");
  const runner = createCompiledHostRunner(I);
  try {
    let source = expr ?? fs.readFileSync(file_abs,"utf8");
    let entry = entry_arg ?? "main";
    if (expr !== null && entry_arg === null) {
      const compiled=I.cli_eval_source(source);
      const match=compiled.match(/\n(cli-eval-expression-*)$/);
      if(!match)throw Error("Async definitions require --entry NAME (omit the top-level invocation)");
      entry=match[1];source=compiled.slice(0,match.index);
    }
    let wrapper="host-cli-entry";
    while(source.includes(wrapper)||entry===wrapper)wrapper+="-";
    await runner.run(`${source}\nto ${wrapper} ${entry} l9 .join drop.`,wrapper,{scheduler:true});
  } catch(error) {
    console.error(error.message);process.exitCode=1;
  } finally {runner.close();}
  process.exit(process.exitCode||0);
}

if ( expr !== null ) {
  // One-shot compilation uses the same policy as the direct runtime CLI.
  // REPL and file execution deliberately retain their own semantics.
  const code = I.cli_eval_source( expr );
  I.processor( "{}", "{}", code );
  // 2026-11-24: GPT-6 coding agent under Jean Hugues Noel Robert.
  // Respect a VM FATAL's process.exitCode; an explicit exit(0) overwrote it.
  process.exit( process.exitCode || 0 );
}

if ( file_abs ) {
  const src = fs.readFileSync( file_abs, "utf8" );
  I.processor( "{}", "{}", src );
  process.exit( process.exitCode || 0 );
}

// No target: minimal REPL.
if ( typeof I.repl === "function" ) {
  I.repl();
} else {
  console.error( "REPL not available in this build" );
  process.exit( 1 );
}
