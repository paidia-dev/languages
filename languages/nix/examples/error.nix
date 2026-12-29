# A text and a number cannot be joined: `toString port` makes a text of
# the number. The message says where it was, and how Nix came there.
let
  address = host: port: "http://" + host + ":" + port;
in
{
  website = address "localhost" "8080";
  database = address "localhost" 5432;
}
