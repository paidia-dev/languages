/* What the driver (Playground.hs) cannot ask the runtime in Haskell. */
#include <Rts.h>

/* Whether the runtime itself waits for this thread to end. */
HsInt playground_bound(StgTSO *thread) { return thread->bound != NULL; }
