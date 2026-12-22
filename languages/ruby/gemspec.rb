# frozen_string_literal: true

# What RubyGems reads in the specification of each gem, for ./libraries.ts:
#
#   ruby gemspec.rb <directory>…
#
# prints a list in JSON, an entry for each directory, `null` where there is no gem. A directory is
# one that a gem was installed in, with `specifications/`, or a gem's source, with its `.gemspec`.
require "json"
require "rubygems"
require "stringio"

# Most specifications ask git which files the gem has. Here is no git, and no one asks for them.
module Kernel
  def `(_command) = ""
end
def IO.popen(*, **) = block_given? ? yield(StringIO.new) : StringIO.new

puts(JSON.generate(ARGV.map do |directory|
  installed = Dir.glob("#{directory}/lib/ruby/gems/*/specifications/*.gemspec").first
  file = installed || Dir.glob("#{directory}/*.gemspec").min or next
  spec = Gem::Specification.load(file) or next { error: "RubyGems cannot read #{File.basename(file)}" }
  {
    name: spec.name,
    version: spec.version.to_s,
    licenses: spec.licenses,
    # Without the directory of what was compiled for this machine.
    paths: spec.require_paths.reject { File.absolute_path?(_1) },
    extensions: spec.extensions,
    root: installed ? File.join(File.dirname(file, 2), "gems", spec.full_name) : directory,
  }
end))
