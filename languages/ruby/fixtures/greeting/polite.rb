# frozen_string_literal: true

# A library of a site's own, for checks.ruby-libraries (docs/plan.md L62).
module Greeting
  # Greets someone by name.
  def self.hello(name) = "Good day, #{name}!"

  def self.everyone = hello("everyone")
end
