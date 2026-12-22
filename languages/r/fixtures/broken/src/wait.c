#include <sys/sem.h>
#include <Rinternals.h>

SEXP C_wait(void)
{
    return ScalarInteger(semget(IPC_PRIVATE, 1, 0600));
}
