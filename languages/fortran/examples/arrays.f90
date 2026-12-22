! Whole arrays in one expression, and formats that lay them out.
program arrays
  implicit none
  integer, parameter :: n = 4
  integer :: i, j
  real :: a(n, n), b(n, n), x(n)

  a = reshape([((1.0 / (i + j - 1), i = 1, n), j = 1, n)], [n, n])
  b = matmul(a, transpose(a))
  x = sum(b, dim=1)

  print '(a)', "The Hilbert matrix times its transpose:"
  do i = 1, n
    print '(*(f8.4))', b(i, :)
  end do
  print '(a, *(f8.4))', "The sum of each column:", x
  print '(a, i0)', "The largest is in column ", maxloc(x, dim=1)

  where (b < 0.5) b = 0
  print '(i0, a)', count(b > 0), " elements are at least 0.5"
end program arrays
