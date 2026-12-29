/**
 * Checks what a page's tests say of a program in OpenQASM and in Q# (tests.ts). Run by the
 * `openqasm-tests` and `qsharp-tests` checks:
 *
 *   node languages/qdk/tests.check.ts <package-dir> <openqasm|qsharp>
 */
import { type Case, checkTests } from "../tests.check.ts";

const [dir, id] = process.argv.slice(2);

const HEAD = 'include "stdgates.inc";\nqubit[2] q;\n';

const openqasm: Case[] = [
  {
    name: "the same state by other gates, but for a global phase, and whatever is measured after it",
    setup: HEAD,
    code: "x q[0];\nz q[0];\nh q[1];\nbit[2] c = measure q;\nx q[1];\n",
    tests: "// One, and both at once\nx q[0];\nh q[1];\n",
    gives: "ok\nok One, and both at once",
  },
  {
    name: "another state, with the same chances: both are told",
    setup: HEAD,
    code: "h q[0];\n",
    tests: "h q[0];\ns q[0];\n",
    gives: /^ok\nFAIL The quantum state: .*0\.7071i \|10⟩.*0\.7071 \|10⟩/s,
  },
  {
    name: "a state of many small parts",
    setup: 'include "stdgates.inc";\nqubit[10] q;\n',
    code: "h q;\n",
    tests: "for int i in [0:9] { h q[9 - i]; }\n",
    gives: "ok\nok The quantum state",
  },
  {
    name: "a measurement in a loop, after gates in it",
    setup: HEAD,
    code: "for int i in [0:0] {\n  x q[0];\n  measure q[1];\n}\n",
    tests: "x q[0];\n",
    gives: "ok\nok The quantum state",
  },
  {
    name: "a program that does not compile has not passed",
    setup: HEAD,
    code: "h r;\n",
    tests: "h q[0];\n",
    gives: "error\nFAIL The quantum state: undefined symbol: r\nat 1:3 undefined symbol: r",
  },
];

const qsharp: Case[] = [
  {
    name: "each test runs by itself, whatever the one before it left",
    setup: "function Hidden() : Int { 3 }\n",
    code: 'operation Two() : Int { Message("two"); Hidden() - 1 }\n',
    tests: `import Std.Diagnostics.Fact;
// @Test() operation Off() : Unit { }
@Test()
operation First() : Unit { Fact(Two() == 2, "two"); }
@Test()
function Fails() : Unit { Fact(Hidden() == 2, "three is not two"); }
@Test()
operation Keeps() : Unit { use q = Qubit(); X(q); }
@Test()
operation Last() : Unit { }
`,
    gives:
      /^ok\nok First\nFAIL Fails: three is not two\nFAIL Keeps: Qubit0 released while not in .*\nok Last$/s,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "operation Loops() : Unit { while true { } }\n",
    tests:
      "@Test()\noperation First() : Unit { }\n@Test()\noperation Second() : Unit { Loops(); }\n",
    gives: "timeout\nok First",
    timeoutMs: 3000,
  },
  {
    name: "a program that does not compile passes no test",
    code: "operation Main() : Unit { Foo(); }\n",
    tests: "@Test()\noperation First() : Unit { }\n",
    gives: "error\nFAIL First: name error: `Foo` not found\nat 1:27 name error: `Foo` not found",
  },
  {
    name: "tests that hold none",
    code: "operation Main() : Unit { }\n",
    tests: "operation First() : Unit { }\n",
    gives: "error\nFAIL tests.qs: no test ran",
  },
];

await checkTests(dir, id === "qsharp" ? ".qs" : ".qasm", id === "qsharp" ? qsharp : openqasm);
