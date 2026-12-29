! On which world are you? Let a stone swing on a string. Type its
! length in metres, and the seconds of ten swings, there and back.
program pendulum
  implicit none
  character(*), parameter :: worlds(3) = ["the Moon ", "Mars     ", "the Earth"]
  real, parameter :: known(3) = [1.62, 3.73, 9.81], pi = acos(-1.0)
  real :: length, seconds, gravity
  integer :: status

  do
    read (*, *, iostat=status) length, seconds
    if (status /= 0) exit
    gravity = length * (2 * pi / (seconds / 10))**2
    print '(f5.2, 2a)', gravity, " m/s2 as on ", &
      worlds(minloc(abs(known - gravity), dim=1))
  end do
end program pendulum
