! Two flames under a metal plate: how far does the heat get?
program heat
  implicit none
  integer, parameter :: n = 34
  character(*), parameter :: colours(0:4) = & ! from cold to hot
    ["[34m░", "[36m▒", "[32m▒", "[33m▓", "[31m█"]
  real :: plate(0:n+1, 0:n+1)
  logical :: flame(n, n)
  integer :: step, i, j

  flame = .false.
  flame(9:12, 6:12) = .true.
  flame(21:25, 22:26) = .true.

  plate = 0
  do step = 1, 200
    ! Each place takes the mean of its four neighbours.
    plate(1:n, 1:n) = 0.25 * (plate(0:n-1, 1:n) + plate(2:n+1, 1:n) &
                            + plate(1:n, 0:n-1) + plate(1:n, 2:n+1))
    where (flame) plate(1:n, 1:n) = 100
  end do

  do i = 2, n, 2
    print '(*(a))', (achar(27), colours(int(plate(i, j) / 20.01)), j = 1, n)
  end do
end program heat
