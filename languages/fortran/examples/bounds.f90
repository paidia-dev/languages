! How much warmer is the next day? After the last there is none, and
! the program says where it looked for it.
program bounds
  implicit none
  integer :: degrees(7) = [14, 16, 21, 22, 15, 13, 17]
  integer :: day

  do day = 1, 7
    print '(a, i0, a, sp, i0)', "after day ", day, ": ", degrees(day + 1) - degrees(day)
  end do
end program bounds
