// Write the policies: friends may look at a photo that is not private,
// and an owner may do everything with their own.
permit (principal, action, resource)
when { principal == resource.owner };

permit (principal in Group::"friends", action == Action::"view", resource)
when { !resource.private };
