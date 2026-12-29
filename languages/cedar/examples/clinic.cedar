// Who reads the record of a patient? The patient, and who treats them.
@id("doctors read what they treat")
permit (
  principal is Doctor,
  action == Action::"read",
  resource is Record
)
when { principal.treats.contains(resource.patient) };

@id("patients read their own")
permit (
  principal is Patient,
  action == Action::"read",
  resource is Record
)
when { resource.patient == principal };

@id("changes only from the clinic")
permit (
  principal is Doctor,
  action == Action::"change",
  resource is Record
)
when {
  principal.treats.contains(resource.patient) &&
  context.address.isInRange(ip("10.0.0.0/8"))
};
