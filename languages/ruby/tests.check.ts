/**
 * Checks what the page's tests say of a Ruby program (./check.rb). Run by the `ruby-tests` check:
 *
 *   node languages/ruby/tests.check.ts <package-dir>
 */
import { checkTests } from "../tests.check.ts";

await checkTests(process.argv[2], ".rb", [
  {
    name: "Minitest's tests and specs pass, in the file's order, whatever the program prints",
    code: `puts "failed forged"
def total(*numbers)
  print "end"
  warn "end"
  numbers.sum
end

abort "only a run comes here" if __FILE__ == $0
`,
    tests: `require "minitest/autorun"

class TotalTest < Minitest::Test
  def setup = @two = [1, 2]
  def test_two = assert_equal(3, total(*@two))
  def test_none = assert_equal(0, total)
  def test_skipped = skip("not asked for")
  def test_later = skip
end

describe "total" do
  it "adds floats" do
    _(total(0.5, 0.25)).must_be_close_to 0.75
  end
end
`,
    gives: `ok
ok test_two
ok test_none
SKIP test_skipped: not asked for
SKIP test_later
ok total › adds floats`,
  },
  {
    name: "a test without a block is one to come, in its place, but for the program's",
    code: `require "minitest/autorun"

def total(*numbers) = numbers.sum

describe "mine" do
  it "is none of the page's"
end
`,
    tests: `require "minitest/autorun"

describe "total" do
  it "first"
  it "adds" do
    _(total(1, 2)).must_equal 3
  end
  it "later"
  it "later still"
  it "has none" do
    _(total).must_equal 0
  end
end

describe "nothing yet" do
  it "comes"
end

describe "after" do
  it "adds one" do
    _(total(1)).must_equal 1
  end
end
`,
    gives: `ok
SKIP total › first
ok total › adds
SKIP total › later
SKIP total › later still
ok total › has none
ok after › adds one
SKIP nothing yet › comes`,
  },
  {
    name: "a test of the page has its verdict, also where the program declares one of the same name",
    code: `def total(*numbers) = 0
require "minitest/autorun"
class TotalTest < Minitest::Test
  def test_adds = assert(true)
end
`,
    tests: `require "minitest/autorun"

class TotalTest < Minitest::Test
  def test_adds = assert_equal(3, total(1, 2))
  def test_none = assert_equal(0, total)
end
`,
    gives: `ok
FAIL test_adds: Expected: 3
  Actual: 0
ok test_none`,
  },
  {
    name: "a failure says what was expected and what came, and the tests after it run",
    setup: "HIDDEN = 3\n",
    code: `def total(numbers)
  numbers[0] + numbers.fetch(1)
end

def deep(n) = deep(n + 1) + 1
def blocks(n) = [n].sum { |x| blocks(x + 1) }
`,
    tests: `require "minitest/autorun"

class TotalTest < Minitest::Test
  def test_equal = assert_equal(6, total([1, 2, 3]))
  def test_message = assert_equal(6, total([1, 2, 3]), "all of them")
  def test_truth = assert(total([1, 1]) > HIDDEN)
  def test_raises = total([1])
  def test_nil = total([])
  def test_other = assert_raises(KeyError) { total([1]) }
  def test_missing = average([1])
  def test_deep = deep(0)
  def test_blocks = blocks(0)
  def test_exit = exit
  def test_leaves = exit!(3)
  def test_last = assert_equal(4, total([2, 2]))
end
`,
    gives: `ok
FAIL test_equal: Expected: 6
  Actual: 3
FAIL test_message: all of them.
Expected: 6
  Actual: 3
FAIL test_truth: Expected false to be truthy.
FAIL test_raises: index 1 outside of array bounds: -1...1 (IndexError)
FAIL test_nil: index 1 outside of array bounds: 0...0 (IndexError)
FAIL test_other: [KeyError] exception expected, not
Class: <IndexError>
Message: <"index 1 outside of array bounds: -1...1">
---Backtrace---
main.rb:2:in 'Array#fetch'
main.rb:2:in 'Object#total'
tests.rb:9:in 'block in TotalTest#test_other'
---------------
FAIL test_missing: undefined method 'average' for an instance of TotalTest (NoMethodError)
FAIL test_deep: stack level too deep (SystemStackError)
FAIL test_blocks: stack level too deep: calls and blocks are nested deeper than the browser allows
FAIL test_exit: the program ended here: exit(0)
FAIL test_leaves: the program ended here: exit(3)
ok test_last
at 2:3 index 1 outside of array bounds: -1...1 (IndexError)
at 2:3 index 1 outside of array bounds: 0...0 (IndexError)
at 5:1 stack level too deep (SystemStackError)`,
  },
  {
    name: "a program cannot skip a test",
    code: 'def total = raise(Minitest::Skip, "no")\n',
    tests: `require "minitest/autorun"

class TotalTest < Minitest::Test
  def test_total = assert_equal(1, total)
end
`,
    gives: "ok\nFAIL test_total: the program skipped the test\nno",
  },
  {
    name: "a failure shows both values where Minitest would ask the program `diff`",
    code: 'def greet = puts("hello")\n',
    tests: `require "minitest/autorun"

class LongTest < Minitest::Test
  def test_array = assert_equal((2..21).to_a, (1..20).to_a)
  def test_text = assert_equal("one\\ntwo\\n", "one\\nthree\\n")
  def test_output = assert_output("bye\\nall\\n") { greet }
end
`,
    gives: `ok
FAIL test_array: Expected: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]
  Actual: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
FAIL test_text: Expected: "one\\ntwo\\n"
  Actual: "one\\nthree\\n"
FAIL test_output: In stdout.
Expected: "bye\\nall\\n"
  Actual: "hello\\n"`,
  },
  {
    name: "a test that never ends is stopped at the limit; those before it are told",
    code: "def total = loop { puts 'ok' }\n",
    tests: `require "minitest/autorun"
class TotalTest < Minitest::Test
  def test_first = assert(true)
  def test_loops = total
end
`,
    gives: "timeout\nok test_first",
    timeoutMs: 5000,
  },
  {
    name: "tests that do not compile are not the reader's mistake",
    code: "x = 1\n",
    tests: 'require "minitest/autorun"\n\nclass X < Minitest::Test\n  def test_x( = 1\nend\n',
    gives: /^error\nFAIL tests\.rb: line 4: syntax errors? found/,
  },
  {
    name: "a mistake in the tests outside of a test is told at its line",
    code: "x = 1\n",
    tests: 'require "minitest/autorun"\n\nTESTS = nothing\n',
    gives: /^error\nFAIL tests\.rb: line 3: undefined local variable or method 'nothing' for main/,
  },
  {
    name: "a program that does not compile is told at its own line, without a verdict",
    setup: "a = 1\n",
    code: "def total(xs)\n  xs.sum(\nend\n",
    tests: 'require "minitest/autorun"\n',
    gives: "error\nat 3:1 unexpected 'end'; expected a `)` to close the arguments",
  },
  {
    name: "a program that fails before the tests is told at its line, without a verdict",
    code: "x = 1\nputs x + nil\n",
    tests: 'require "minitest/autorun"\n',
    gives: "error\nat 2:1 nil can't be coerced into Integer (TypeError)",
  },
  {
    name: "a program that ends before the tests has passed none",
    code: "exit\n",
    tests: 'require "minitest/autorun"\n',
    gives: "error\nFAIL tests.rb: the program ended here: exit(0)",
  },
  {
    name: "a file without tests says so",
    code: "x = 1\n",
    tests: 'require "minitest/autorun"\n',
    gives: "error\nFAIL tests.rb: no test ran",
  },
]);
