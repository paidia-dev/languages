# A link often tells where you found it. Which parts of this one do so,
# and what is the link without them?
def tracks: test("^(utm_|fbclid|gclid)");

"https://museum.example/tickets?day=2027-05-01&utm_source=newsletter"
+ "&seats=2&utm_campaign=spring&fbclid=IwAR0x9"

# Named groups of a regular expression become an object.
| capture("^(?<page>[^?]+)[?](?<query>.*)$")
| .page as $page
| .query / "&"
| { tells: map(select(tracks)),
    clean: "\($page)?\(map(select(tracks | not)) | join("&"))" }
