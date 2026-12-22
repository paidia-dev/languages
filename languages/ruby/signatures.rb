# frozen_string_literal: true

# The signatures of Ruby files in RBS, from which the editor knows a library, for ./libraries.ts:
#
#   ruby signatures.rb < [[path, …], …]
#
# reads lists of files, one for each library, and prints a list of texts, in JSON.
#
# `rbs prototype` writes them, each with the comment above the method. Where it has no type for what a
# method returns, TypeProf's is taken, which it infers from all the files together.
require "json"
require "rbs"
require "rbs/prototype/helpers"
require "rbs/prototype/node_usage"
require "rbs/prototype/rb"
require "stringio"
require "timeout"
require "typeprof"
require "typeprof/core"

# A type longer than this says less than none: a list of a hundred symbols.
LONGEST = 200

UNTYPED = RBS::Types::Bases::Any.new(location: nil)

# What TypeProf infers that each method returns: `{ "Greeting.hello" => "String" }`.
def inferred(files)
  service = TypeProf::Core::Service.new({})
  files.each { service.update_rb_file(_1, File.read(_1)) }
  files.each_with_object({}) do |file, found|
    owners = []
    service.dump_declarations(file).each_line do |line|
      depth = line[/\A */].size / 2
      case line
      when /\A *(?:class|module) ([\w:]+)/ then owners[depth..] = [$1]
      when /\A *def (self\.)?(\S+): .* -> (.+)$/
        found["#{owners[0...depth].last || "Object"}#{$1 ? "." : "#"}#{$2}"] = $3
      end
    end
  end
end

# Goes through the declarations, puts in the types that `returns` knows, and leaves out what is there
# already: RBS takes a constant, or a method of a class, once.
def completed(declarations, owner, returns, seen)
  declarations.select do |entry|
    case entry
    when RBS::AST::Declarations::Class, RBS::AST::Declarations::Module
      name = "#{owner}#{entry.name}"
      entry.members.replace(completed(entry.members, "#{name}::", returns, seen))
      next true
    when RBS::AST::Declarations::Constant then key = "#{owner}#{entry.name}"
    when RBS::AST::Members::MethodDefinition
      key = "#{owner.delete_suffix("::")}#{entry.singleton? ? "." : "#"}#{entry.name}"
      type = returns[key]
      entry.overloads.map! { _1.update(method_type: returning(_1.method_type, type)) } if type
    else next true
    end
    seen.add?(key)
  end
end

def returning(method, type)
  return method if type.size > LONGEST || !method.type.return_type.is_a?(RBS::Types::Bases::Any)
  method.update(type: method.type.with_return_type(RBS::Parser.parse_type(type) || UNTYPED))
rescue RBS::ParsingError
  method
end

libraries = JSON.parse($stdin.read)
returns = begin
  Timeout.timeout(120) { inferred(libraries.flatten) }
rescue StandardError, SystemStackError => error
  warn "ruby: TypeProf infers no types for these libraries: #{error.message.lines.first}"
  {}
end
puts(JSON.generate(libraries.map do |files|
  seen = Set.new
  out = StringIO.new
  files.each do |file|
    parser = RBS::Prototype::RB.new
    parser.parse(File.read(file))
    RBS::Writer.new(out:).write(completed(parser.decls, "", returns, seen))
  end
  out.string
end))
