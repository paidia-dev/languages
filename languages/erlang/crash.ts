/**
 * AtomVM's own messages, on its standard error, as Erlang writes them. A process that dies of
 * an error leaves a dump there (its registers, its stack, its mailbox); Erlang reports the
 * process, the error and the calls. An exit is no error, and gets no report. What the
 * virtual machine says of modules it looks for is left out: the program gets an `undef`.
 */
const DUMP = /CRASH \n=+\npid: (\S+)\n\nStacktrace:\n(.*)\n[\s\S]*?\nx\[0\]: (.*)\nx\[1\]: (.*)\n/;
const END = "**End Of Crash Report**\n";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** The date of a report's heading, as in `=ERROR REPORT==== 5-Dec-2026::14:03:09.120000 ===`. */
export function stamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${date.getDate()}-${MONTHS[date.getMonth()]}-${date.getFullYear()}`;
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(":");
  return `${day}::${time}.${String(date.getMilliseconds()).padStart(3, "0")}000`;
}

/** Splits what the virtual machine wrote into finished reports and the rest. */
export function reports(text: string, now: Date): { reports: string; rest: string } {
  let done = "";
  let rest = text;
  for (;;) {
    const end = rest.indexOf(END);
    if (end < 0) return { reports: done, rest };
    done += report(rest.slice(0, end), now);
    rest = rest.slice(end + END.length);
  }
}

function report(dump: string, now: Date): string {
  const [, pid, stack, kind, reason] = DUMP.exec(dump) ?? [];
  if (pid === undefined || (kind !== "error" && kind !== "throw")) return "";
  const why = kind === "throw" ? `{nocatch,${reason}}` : reason;
  return `=ERROR REPORT==== ${stamp(now)} ===\nError in process ${pid} with exit value:\n{${why},${stack}}\n\n`;
}
