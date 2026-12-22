! An index outside an array ends the program, which says where.
program bounds
  implicit none
  integer :: squares(5), i

  do i = 1, 6
    squares(i) = i**2
    print *, squares(i)
  end do
end program bounds
