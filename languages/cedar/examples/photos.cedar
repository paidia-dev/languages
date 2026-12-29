// Alice shares photos with her friends, and Bob is one of them.
// Does he see the photo of her diary?
@id("owners do everything")
permit (principal, action, resource)
when { resource.owner == principal };

@id("friends look at photos")
permit (
  principal in Group::"friends",
  action == Action::"view",
  resource
);

// One policy that forbids wins over all that permit.
@id("private is private")
forbid (principal, action, resource)
when { resource.private }
unless { resource.owner == principal };

@id("deleting needs a second factor")
forbid (principal, action == Action::"delete", resource)
unless { context has mfa && context.mfa };
