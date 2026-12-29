// Who reads a school report? The parents do, until their child is 18.
@id("parents read it until 18")
permit (principal is Parent, action == Action::"read", resource)
when {
  principal.children.contains(resource.pupil) &&
  resource.pupil.age < 18
};

@id("pupils read their own")
permit (principal is Pupil, action == Action::"read", resource)
when { resource.pupil == principal };

@id("teachers read and write in their class")
permit (principal is Teacher, action, resource)
when { resource.pupil in principal.class };
