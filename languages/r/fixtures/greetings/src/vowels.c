#include <string.h>
#include <Rinternals.h>
#include <R_ext/Rdynload.h>

SEXP C_vowels(SEXP x)
{
    SEXP counts = PROTECT(allocVector(INTSXP, XLENGTH(x)));
    for (R_xlen_t i = 0; i < XLENGTH(x); i++) {
	int n = 0;
	for (const char *p = CHAR(STRING_ELT(x, i)); *p; p++)
	    if (strchr("aeiouAEIOU", *p)) n++;
	INTEGER(counts)[i] = n;
    }
    UNPROTECT(1);
    return counts;
}

/* The package nnet has a function of this name too. */
SEXP VR_dfunc(void) { return ScalarInteger(42); }

static const R_CallMethodDef calls[] = {
    {"C_vowels", (DL_FUNC) &C_vowels, 1},
    {"C_answer", (DL_FUNC) &VR_dfunc, 0},
    {NULL, NULL, 0}
};

void R_init_greetings(DllInfo *dll) { R_registerRoutines(dll, NULL, calls, NULL, NULL); }
