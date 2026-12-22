! Derived types that extend one another, and a procedure of each that a call chooses at run time.
module shapes
  implicit none
  real, parameter :: pi = acos(-1.0)

  type, abstract :: shape
    character(:), allocatable :: name
  contains
    procedure(area_of), deferred :: area
  end type shape

  abstract interface
    pure real function area_of(self)
      import :: shape
      class(shape), intent(in) :: self
    end function area_of
  end interface

  type, extends(shape) :: circle
    real :: radius
  contains
    procedure :: area => circle_area
  end type circle

  type, extends(shape) :: rectangle
    real :: width, height
  contains
    procedure :: area => rectangle_area
  end type rectangle

contains

  pure real function circle_area(self) result(area)
    class(circle), intent(in) :: self
    area = pi * self%radius**2
  end function circle_area

  pure real function rectangle_area(self) result(area)
    class(rectangle), intent(in) :: self
    area = self%width * self%height
  end function rectangle_area

  subroutine describe(it)
    class(shape), intent(in) :: it
    print '(a, t12, f8.2)', it%name, it%area()
  end subroutine describe

end module shapes

program main
  use shapes
  implicit none

  call describe(circle("a circle", 1.5))
  call describe(rectangle("a square", 2.0, 2.0))
  call describe(rectangle("a door", 0.9, 2.1))
end program main
