// A server of short links, and a visitor. Both are in this program:
// nothing leaves the page.
package main

import (
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
)

var links = map[string]string{
	"moon": "/articles/why-the-moon-has-phases",
	"tide": "/articles/two-tides-a-day",
}

func main() {
	site := http.NewServeMux()
	site.HandleFunc("GET /{short}", func(w http.ResponseWriter, r *http.Request) {
		if long, ok := links[r.PathValue("short")]; ok {
			http.Redirect(w, r, long, http.StatusFound)
		} else {
			http.NotFound(w, r)
		}
	})
	site.HandleFunc("GET /articles/{name}", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, "The article")
	})
	server := httptest.NewServer(site)
	defer server.Close()

	for _, short := range []string{"/moon", "/mars"} {
		answer, err := http.Get(server.URL + short)
		if err != nil {
			log.Fatal(err)
		}
		answer.Body.Close()
		fmt.Printf("%s: %s\n  %s\n", short, answer.Status, answer.Request.URL.Path)
	}
}
