module heat
  use units, only: absolute_zero
  implicit none
contains
  elemental real function kelvin(celsius)
    real, intent(in) :: celsius
    kelvin = celsius - absolute_zero
  end function kelvin
end module heat
