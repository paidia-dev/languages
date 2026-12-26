// biome-ignore-all lint/correctness/noUnusedVariables: js_of_ocaml finds each primitive by its Provides comment
// biome-ignore-all lint/correctness/noUndeclaredVariables: js_of_ocaml links what a Requires comment names
// Primitives that make the JavaScript toplevel act and speak as the WebAssembly one.

// js_of_ocaml keeps the program's directory in a variable of its own, with a `/` at its end. Here
// the page's `process` (../files.ts) has it.

//Provides: caml_sys_getcwd
//Requires: caml_string_of_jsstring
function caml_sys_getcwd() {
  return caml_string_of_jsstring(globalThis.process.cwd());
}

//Provides: caml_sys_chdir
//Requires: caml_current_dir, caml_trailing_slash, caml_jsstring_of_string, caml_raise_sys_error
function caml_sys_chdir(path) {
  try {
    globalThis.process.chdir(caml_jsstring_of_string(path));
  } catch (error) {
    caml_raise_sys_error(String(error));
  }
  caml_current_dir = caml_trailing_slash(globalThis.process.cwd());
  return 0;
}

// The errors that js_of_ocaml finds before it asks for a file are in Node.js's form (`ENOENT: No such
// file or directory,  ''`). These are in the system's.

//Provides: caml_raise_sys_error (const)
//Requires: caml_raise_with_arg, caml_global_data, caml_string_of_jsstring
function caml_raise_sys_error(message) {
  caml_raise_with_arg(
    caml_global_data["predef:Sys_error"],
    caml_string_of_jsstring(
      message === "Cannot output to a closed channel" ? "Bad file descriptor" : message,
    ),
  );
}

//Provides: caml_raise_system_error
//Requires: caml_named_value, caml_raise_with_args, make_unix_err_args, caml_raise_sys_error
function caml_raise_system_error(raise_unix, code, command, message, path) {
  const unix_error = raise_unix && caml_named_value("Unix.Unix_error");
  if (unix_error) caml_raise_with_args(unix_error, make_unix_err_args(code, command, path));
  const words = message.charAt(0).toUpperCase() + message.slice(1);
  caml_raise_sys_error(path === undefined ? words : `${path}: ${words}`);
}
