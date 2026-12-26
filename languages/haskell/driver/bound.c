/* What the driver (Playground.hs) cannot ask the runtime or the system in Haskell. */
#include <Rts.h>
#include <unistd.h>

/* Whether the runtime itself waits for this thread to end. */
HsInt playground_bound(StgTSO *thread) { return thread->bound != NULL; }

/* Whether the thread waits for another: on an MVar or in a transaction. One that waits for JavaScript, as
   `threadDelay' does, is marked as on an MVar too, but names none. */
HsInt playground_waits(StgTSO *thread) {
  switch (thread->why_blocked) {
    case BlockedOnSTM:
      return 1;
    case BlockedOnMVar:
    case BlockedOnMVarRead: {
      StgHalfWord type = get_itbl(UNTAG_CLOSURE(thread->block_info.closure))->type;
      return type == MVAR_CLEAN || type == MVAR_DIRTY;
    }
    default:
      return 0;
  }
}

/* The directory a program starts in: the one of the reader's file, whose messages name it without, and of
   the files beside it (`HOME` in worker.ts). */
void playground_home(void) { (void)!chdir("/tmp/code"); }
