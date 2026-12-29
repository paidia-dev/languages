! How fast do you fall at most? As fast as the air allows.
module falling
  implicit none

  type :: body
    character(14) :: name
    real :: mass, area, drag ! kg, m², and 0.5 for a ball, 1.4 for a cup
  contains
    procedure :: top_speed
  end type body

contains

  ! In metres a second. Elemental: it also takes a whole array.
  elemental real function top_speed(self)
    class(body), intent(in) :: self
    real, parameter :: gravity = 9.81, air = 1.2 ! kg a cubic metre
    top_speed = sqrt(2 * self%mass * gravity / (air * self%area * self%drag))
  end function top_speed

end module falling

program main
  use falling
  implicit none
  type(body) :: bodies(5)
  integer :: i

  bodies = [body("a raindrop", 3.4e-5, 1.3e-5, 0.5), &
            body("a mouse", 0.02, 0.003, 1.0), &
            body("a cat", 4.0, 0.1, 1.0), &
            body("a skydiver", 90.0, 0.6, 0.9), &
            body("a parachutist", 90.0, 25.0, 1.4)]
  print '(a, i4, a)', (bodies(i)%name, nint(3.6 * bodies(i)%top_speed()), " km/h", i = 1, 5)
  print '(2a)', "The fastest is ", bodies(maxloc(bodies%top_speed(), dim=1))%name
end program main
