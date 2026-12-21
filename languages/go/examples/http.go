package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/http/httptest"
)

type Greeting struct {
	Name string `json:"name"`
	Text string `json:"text"`
}

func greet(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(Greeting{name, "Hello, " + name + "!"})
}

func ask(url string) (*Greeting, error) {
	answer, err := http.Get(url)
	if err != nil {
		return nil, err
	}
	defer answer.Body.Close()
	if answer.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the server says %s", answer.Status)
	}
	var greeting Greeting
	return &greeting, json.NewDecoder(answer.Body).Decode(&greeting)
}

// Both ends of the connection are in this program: nothing leaves the page.
func main() {
	routes := http.NewServeMux()
	routes.HandleFunc("GET /hello/{name}", greet)
	server := httptest.NewServer(routes)
	defer server.Close()

	greeting, err := ask(server.URL + "/hello/gopher")
	if err != nil {
		log.Fatal(err)
	}
	fmt.Printf("%+v\n", *greeting)

	_, err = ask(server.URL + "/goodbye")
	fmt.Println("Error:", err)
}
