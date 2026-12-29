// Who may do what on a site for photos?

@id("owners do everything")
permit (principal, action, resource)
when { resource.owner == principal };

@id("friends look at photos")
permit (
  principal in Group::"friends",
  action == Action::"view",
  resource
);

// A policy that forbids wins over every one that permits.
@id("deleting needs a second factor")
forbid (principal, action == Action::"delete", resource)
unless { context has mfa && context.mfa };
