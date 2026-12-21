# Values with named parts, and pattern matching on them.
Circle = Data.define(:radius)
Rect = Data.define(:width, :height)

def area(shape)
  case shape
  in Circle(radius:) then Math::PI * radius**2
  in Rect(width:, height:) if width == height then width**2
  in Rect(width:, height:) then width * height
  end
end

[Circle.new(radius: 1), Rect.new(width: 2, height: 3), Rect.new(width: 4, height: 4)].each do |shape|
  puts "#{shape.inspect}: #{area(shape).round(2)}"
end
