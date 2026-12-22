! The sieve of Eratosthenes, in arrays as large as the program finds they must be.
program primes
  use, intrinsic :: iso_fortran_env, only: int64
  implicit none
  logical, allocatable :: is_prime(:)
  integer, allocatable :: found(:)
  integer :: i, n

  n = 100
  allocate (is_prime(n), source=.true.)
  is_prime(1) = .false.
  do i = 2, int(sqrt(real(n)))
    if (is_prime(i)) is_prime(i*i:n:i) = .false.
  end do

  found = pack([(i, i=1, n)], is_prime)
  print '(i0, a, i0, a)', size(found), " primes up to ", n, ":"
  print '(10i4)', found
  print '(a, i0)', "Their product up to 40: ", product(int(found, int64), mask=found < 40)
end program primes
