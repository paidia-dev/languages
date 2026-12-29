(import (scheme base) (scheme char) (scheme write))

;; Is it a haiku? Five syllables, seven, and five. A group of vowels counts
;; as a syllable: right for these lines, but not for every English word.
(define (vowel? c)
  (memv (char-downcase c) '(#\a #\e #\i #\o #\u #\y)))

(define (syllables line)
  (let count ((cs (string->list line)) (inside #f) (n 0))
    (cond ((null? cs) n)
          ((not (vowel? (car cs))) (count (cdr cs) #f n))
          (inside (count (cdr cs) #t n))
          (else (count (cdr cs) #t (+ n 1))))))

(define lines
  (let next ((line (read-line)))
    (if (eof-object? line) '() (cons line (next (read-line))))))

(for-each (lambda (line)
            (display (syllables line))
            (display "  ")
            (display line)
            (newline))
          lines)

(display (if (equal? (map syllables lines) '(5 7 5)) "A haiku!" "Not yet."))
(newline)
