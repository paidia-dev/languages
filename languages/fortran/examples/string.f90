! A plucked string: the wave runs both ways, and each end sends it
! back upside down. Pluck it elsewhere: 1 to 34.
program string
  implicit none
  integer, parameter :: n = 34, pluck = 12
  character(*), parameter :: signs(-2:2) = &
    ["[34m█", "[34m▀", "[39m─", "[33m▄", "[33m█"]
  real, dimension(0:n+1) :: before, now, next
  integer :: time, i

  now = [(exp(-((i - pluck) / 2.0)**2), i = 0, n + 1)]
  now([0, n + 1]) = 0 ! The ends are held fast.
  next = now
  before(1:n) = (now(0:n-1) + now(2:n+1)) / 2
  do time = 0, 64
    if (mod(time, 4) == 0) print '(*(a))', &
      (achar(27), signs(nint(min(2.0, max(-2.0, 4 * now(i))))), i = 1, n)
    next(1:n) = now(0:n-1) + now(2:n+1) - before(1:n)
    before = now
    now = next
  end do
end program string
