// biome-ignore-all lint/correctness/noUnusedVariables: js_of_ocaml finds each primitive by its Provides comment
// JavaScript for the C primitives merlin-lib declares that js_of_ocaml's
// runtime lacks (lsp.ml's language server links merlin-lib). The pseudo file
// system is case-sensitive, so a path's case is already exact.

//Provides: ml_merlin_fs_exact_case
function ml_merlin_fs_exact_case(path) {
  return path;
}

//Provides: ml_merlin_fs_exact_case_basename
function ml_merlin_fs_exact_case_basename(_path) {
  return 0; // None
}
