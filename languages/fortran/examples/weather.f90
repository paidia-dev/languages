! Does it matter in a week whether today is sunny or rainy?
program weather
  implicit none
  real, parameter :: follows(3, 3) = reshape([ &
    0.7, 0.2, 0.1, & ! After a sunny day: sun, clouds, rain
    0.3, 0.4, 0.3, & ! After a cloudy day
    0.2, 0.4, 0.4], & ! After a rainy day
    [3, 3])
  real :: chances(3, 2) = reshape([1, 0, 0,  0, 0, 1], [3, 2])
  integer :: day

  print '(a)', "   if today is sun  if it is rain"
  print '(a)', "    sun cloud rain  sun cloud rain"
  do day = 1, 7
    chances = matmul(follows, chances) ! both columns at once
    print '(i2, 2(i5, i6, i5))', day, nint(100 * chances)
  end do
end program weather
