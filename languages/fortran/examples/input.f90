! Standard input and the arguments are the fields below the code.
program input
  implicit none
  character(100) :: name, argument
  integer :: status, i
  real :: x, total

  read (*, '(a)', iostat=status) name
  if (status /= 0 .or. name == "") name = "world"
  print '(3a)', "Hello, ", trim(name), "!"

  ! Every number after the name.
  total = 0
  do
    read (*, *, iostat=status) x
    if (status /= 0) exit
    total = total + x
  end do
  print '(a, f6.2)', "The sum is", total

  do i = 1, command_argument_count()
    call get_command_argument(i, argument)
    print '(a, i0, 2a)', "Argument ", i, ": ", trim(argument)
  end do
end program input
