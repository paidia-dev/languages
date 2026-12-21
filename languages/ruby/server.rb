# frozen_string_literal: true

# What the package asks Ruby about a program it does not run: diagnostics, hover, completion, the
# inferred types, the bytecode and the syntax tree. Runs in an instance that stays
# (./playground.c, `--serve`): `$pg_call` answers a request, JSON in and out:
# `[method, argument, …]`.
#
# The sources, all from Ruby's own distribution and unmodified:
#
#   Prism                 Ruby's parser: errors, warnings and the tree
#   TypeProf              the types of the program: hover, completion after a dot, signatures
#   RBS                   the signatures and documentation of Ruby's core and standard library
#   repl_type_completor   irb's completion: names, and whatever TypeProf has no answer for
#
# TypeProf and the signatures take seconds to load, so `load` does it apart from the start; `hover`,
# `complete` and `types` come after it.
module Playground
  # The constants of a Ruby that has loaded nothing.
  CONSTANTS = Object.constants.to_h { [_1.to_s, true] }.freeze
end

require "json"
require "prism"

module Playground
  FILE = "main.rb"
  UTF16 = Encoding::UTF_16LE

  # LSP's completion item kinds.
  METHOD, VARIABLE, CLASS, KEYWORD = 2, 6, 7, 14

  class << self
    def answer(request)
      name, *arguments = JSON.parse(request)
      JSON.generate(public_send(name, *arguments))
    end

    def version = RUBY_VERSION

    # Prism's errors, and its warnings: those Ruby always prints, and those `ruby -w` adds.
    def diagnose(text)
      result = Prism.parse(text, filepath: FILE)
      found = result.errors.map { [_1, 1] } +
        result.warnings.map { [_1, _1.level == :default ? 2 : 4] }
      found.map do |entry, severity|
        { range: range(entry.location), severity:, source: "ruby", message: entry.message }
      end
    end

    # Loads TypeProf and the signatures, a step at each call; gives how many steps are left.
    def load
      @steps ||= [
        lambda do
          stand_in
          # Without TypeProf's own language server and command line: they need sockets and a terminal.
          %w[version code_range diagnostic core].each { require "typeprof/#{_1}" }
          require "repl_type_completor"
        end,
        lambda do
          loader = RBS::EnvironmentLoader.new
          Dir.children(RBS::Repository::DEFAULT_STDLIB_ROOT).each { loader.add(library: _1, version: nil) }
          $raw_rbs_env = RBS::Environment.from_loader(loader)
        end,
        -> { @service = TypeProf::Core::Service.new({}) },
        lambda do
          @builder = RBS::DefinitionBuilder.new(env: $raw_rbs_env.resolve_type_names)
          ReplTypeCompletor::Types.instance_variable_set(:@rbs_builder, @builder)
          # What `require` completes is what a program finds.
          $LOAD_PATH.delete("/types/lib")
        end,
      ]
      @steps.shift&.call
      @steps.size
    end

    # The signature and the documentation of the name at the position, as Markdown.
    def hover(text, line, character)
      word, first, last = word_at(text, offset_of(text, line, character))
      return if word.nil? || ReplTypeCompletor::Result::RESERVED_WORDS.include?(word)
      shown = @service.hover(FILE, position(text, first)) if infer(text)
      shown = nil if shown.nil? || shown.match?(/\A(\?\?\?|untyped\z)/)
      owner, method = shown&.match(/\A(.*?)#(\S+) : /m)&.captures
      if method.nil?
        # What irb would document for the text up to the end of the word.
        documented = analyze(text[0...last])&.doc_namespace("")
        owner, method = documented.split(/[#.]/, 2) if documented&.match?(/[#.]#{Regexp.escape(word)}\z/)
        singleton = documented&.include?(".")
      else
        owner = owner[/\Asingleton\((.*)\)\z/, 1] || owner
        singleton = shown.start_with?("singleton(")
        owner = class_of(owner)
      end
      if method
        # TypeProf names an alias by the method it stands for: `collect` for `map`.
        type = owner[/\A[\w:]+/]
        aliased = definition(type, word.to_sym, singleton)
        method = word if aliased
        definition = aliased || definition(type, method.to_sym, singleton)
        name = "#{owner}#{singleton ? "." : "#"}#{method}"
        signatures = shown&.split(" : ", 2)&.last&.split(" | ")
        signatures = definition.method_types.map { short(_1.to_s) } if definition
        return if signatures.nil?
        return code(signatures.map { "#{name}: #{_1}" }.join("\n")) + prose(definition&.comments)
      end
      return code("#{word}: #{shown}") + prose(class_comments(word)) if shown
      comments = class_comments(word)
      code(word) + prose(comments) if comments
    end

    # Completion items at the position: `[label, kind, detail]`.
    def complete(text, line, character)
      offset = offset_of(text, line, character)
      before = text[0...offset]
      prefix = before[/[\p{Alnum}_@$]*\z/]
      stem = before[0...before.size - prefix.size]
      receiver = stem[/(&\.|::|(?<!\.)\.)\z/]
      found = receiver ? members(text, stem, receiver, offset) : {}
      analyze(before)&.then do |result|
        locals = names_in_scope(before)
        result.completion_candidates.each do |rest|
          label = prefix + rest
          next if found.key?(label) || hidden?(label)
          found[label] = [kind_of(label, receiver, locals), nil]
        end
      end
      unless receiver
        methods_of(text).each { found[_1] ||= [METHOD, nil] unless prefix.match?(/\A[@$A-Z]/) }
      end
      found.map { |label, (kind, detail)| [label, kind, detail] }
    end

    # The signatures TypeProf infers for the program, in RBS; nil if the text does not parse.
    def types(text)
      @service.dump_declarations(FILE) if infer(text)
    end

    # The bytecode of Ruby's virtual machine, as `ruby --dump=insns` lists it.
    def bytecode(text)
      RubyVM::InstructionSequence.compile(text, FILE, FILE).disasm
    end

    # Prism's syntax tree: `{ label, kind, range, children }`; nil if the text does not parse.
    def tree(text)
      result = Prism.parse(text, filepath: FILE)
      node(result.value) if result.success?
    end

    private

    # What the libraries name and nothing here uses: RubyGems, which is asked for gems (there
    # are none), Ruby's old parser, RBS's command line, and processes.
    def stand_in
      gem = Object.const_set(:Gem, Module.new)
      missing = gem.const_set(:MissingSpecError, Class.new(LoadError))
      gem.define_singleton_method(:loaded_specs) { {} }
      specification = gem.const_set(:Specification, Module.new)
      specification.define_singleton_method(:find_by_name) { |name, *| raise missing, name }
      specification.define_singleton_method(:latest_specs) { |*| [] }
      $LOADED_FEATURES.push("rubygems.rb", "ripper.rb", "rbs/cli.rb", "open3.rb")
      require "rubygems/version"
    end

    def range(location)
      {
        start: { line: location.start_line - 1, character: location.start_code_units_column(UTF16) },
        end: { line: location.end_line - 1, character: location.end_code_units_column(UTF16) },
      }
    end

    # TypeProf's position of an index in `text`.
    def position(text, index)
      before = text[0...index]
      character = before[/[^\n]*\z/].encode(UTF16).bytesize / 2
      TypeProf::CodePosition.from_lsp({ line: before.count("\n"), character: })
    end

    # The index in `text` of an LSP position, whose columns count UTF-16 units.
    def offset_of(text, line, character)
      start = 0
      line.times { start = (text.index("\n", start) || (return text.size)) + 1 }
      units = 0
      while units < character && start < text.size && text[start] != "\n"
        units += text[start].ord > 0xFFFF ? 2 : 1
        start += 1
      end
      start
    end

    # The name at an index of `text`, and the indices where it starts and ends.
    def word_at(text, offset)
      first = text[0...offset][/[\p{Alnum}_@$]*\z/].then { offset - _1.size }
      name = text.match(/\G[@$]*[\p{Alnum}_]+(?:[?!](?!=))?/, first) or return
      [name[0], *name.offset(0)]
    end

    # Gives TypeProf the text; false if it does not parse.
    def infer(text)
      return @parsed if @text == text
      @text = text
      @parsed = @service.update_rb_file(FILE, text)
    rescue StandardError
      # TypeProf stopped on the text: start anew, or it answers for a mix of two texts.
      @service = TypeProf::Core::Service.new({})
      @parsed = false
    end

    # What TypeProf knows after `receiver`, with the operator and the name being typed blanked.
    def members(text, stem, receiver, offset)
      rest = text[offset..].sub(/\A[\p{Alnum}_]*[?!]?/, "")
      return {} unless infer("#{stem.delete_suffix(receiver)} #{rest}")
      found = {}
      at = position(text, stem.size - receiver.size - 1)
      @service.completion(FILE, receiver, at) do |name, signature|
        label = name.to_s
        next if !label.match?(/\A[\p{Alpha}_]/) || label.end_with?("=") || label == "initialize"
        found[label] ||= [METHOD, signature]
      end
      found
    rescue StandardError
      {}
    end

    def analyze(code) = ReplTypeCompletor.analyze(code, binding: Object.new.instance_eval { binding })

    # Whether a name is a constant only of the libraries this file loads.
    def hidden?(label)
      label.match?(/\A[A-Z]\w*\z/) && Object.const_defined?(label) && !CONSTANTS.key?(label) &&
        !$raw_rbs_env.class_decls.key?(type_name(label))
    end

    def kind_of(label, receiver, locals)
      return KEYWORD if !receiver && ReplTypeCompletor::Result::RESERVED_WORDS.include?(label)
      return VARIABLE if label.start_with?("@", "$") || locals.include?(label)
      return CLASS if label.match?(/\A[A-Z]/)
      METHOD
    end

    # The local variables of the scopes open at the end of the text.
    def names_in_scope(text)
      found = []
      queue = [Prism.parse(text).value]
      while (node = queue.shift)
        found.concat(node.locals.map(&:to_s)) if node.respond_to?(:locals)
        queue.concat(node.compact_child_nodes)
      end
      found
    end

    def methods_of(text)
      found = []
      queue = [Prism.parse(text).value]
      while (node = queue.shift)
        found << node.name.to_s if node.is_a?(Prism::DefNode) && node.receiver.nil?
        queue.concat(node.compact_child_nodes)
      end
      found.uniq
    end

    # The class of a type as TypeProf shows it: an array literal is `[Integer, String]`, a hash
    # literal `{ a: Integer }`, a symbol `:a`.
    def class_of(type)
      case type
      when /\A\[/ then "Array"
      when /\A\{/ then "Hash"
      when /\A:/ then "Symbol"
      when "nil" then "NilClass"
      when "true" then "TrueClass"
      when "false" then "FalseClass"
      when "<Proc>" then "Proc"
      else type
      end
    end

    def type_name(name) = RBS::TypeName.parse(name).absolute!

    def definition(owner, method, singleton)
      return if owner.nil? || !$raw_rbs_env.class_decls.key?(type_name(owner))
      type = type_name(owner)
      (singleton ? @builder.build_singleton(type) : @builder.build_instance(type)).methods[method]
    end

    def class_comments(name)
      return unless name.match?(/\A[A-Z]/)
      $raw_rbs_env.class_decls[type_name(name)]&.decls&.filter_map { _1.decl.comment }
    end

    # A type without the `::` before each name.
    def short(type) = type.gsub(/(?<![\w:])::(?=\w)/, "")

    def code(text) = "```ruby\n#{text}\n```"

    # The start of a documentation comment: whole paragraphs, some 800 characters.
    def prose(comments)
      text = comments&.first&.string&.gsub(/<!--.*?-->/m, "")
        &.gsub(/\[([^\]]*)\]\(rdoc-ref:[^)]*\)/, '\1')&.strip
      return "" if text.nil? || text.empty?
      kept = +""
      text.split(/\n{2,}/).each do |paragraph|
        break if !kept.empty? && kept.size + paragraph.size > 800
        kept << "\n\n" << paragraph
      end
      kept
    end

    def node(value)
      detail = case value
      when Prism::CallNode, Prism::DefNode, Prism::LocalVariableWriteNode, Prism::LocalVariableReadNode,
        Prism::ConstantReadNode, Prism::InstanceVariableReadNode, Prism::InstanceVariableWriteNode,
        Prism::RequiredParameterNode
        value.name
      when Prism::IntegerNode, Prism::FloatNode then value.value
      when Prism::StringNode, Prism::SymbolNode then value.unescaped.inspect
      end
      kind = value.class.name.delete_prefix("Prism::").delete_suffix("Node")
      children = value.compact_child_nodes.map { node(_1) }
      {
        label: [kind, detail].compact.join(" "),
        range: range(value.location),
        **(children.empty? ? {} : { children: }),
      }
    end
  end
end

$pg_call = Playground.method(:answer).to_proc
