// Nobody but the owner sees a private photo, whatever else is permitted.
@id("everybody looks at photos")
permit (principal, action == Action::"view", resource);

@id("private photos")
forbid (principal, action, resource is Photo)
when { resource.private }
unless { principal == resource.owner };
