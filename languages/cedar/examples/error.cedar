// Bob is a friend, and still he sees nothing: two words are misspelled.
@id("friends look at open photos")
permit (
  principal in Group::"friends",
  action == Action::"view",
  resource
)
when { !resource.privat };

@id("owners look at all of theirs")
permit (principal, action == Action::"views", resource)
when { resource.owner == principal };
