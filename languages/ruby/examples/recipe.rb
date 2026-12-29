# An American recipe for a kitchen with scales: cups become millilitres.
Amount = Data.define(:number, :unit) do
  def self.parse(text)
    number, unit = text.split
    new(number.to_r, unit)
  end

  def metric
    case self
    in {unit: /^cups?$/, number:} then "#{(number * 237).round(-1)} ml"
    in {unit: "tbsp", number:} then "#{(number * 15).round} ml"
    in {unit: "oz", number:} then "#{(number * 28.35).round(-1)} g"
    in {unit: "F", number:} then "#{((number - 32) * 5 / 9).round(-1)} °C"
    in {number:} then number.to_i.to_s
    end
  end
end

{
  "flour" => "2 cups", "milk" => "3/4 cup", "oil" => "2 tbsp",
  "chocolate" => "6 oz", "eggs" => "3", "oven" => "350 F"
}.each do |what, text|
  puts "#{what.ljust(10)} #{text.ljust(8)} → #{Amount.parse(text).metric}"
end
