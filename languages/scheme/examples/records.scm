(import (scheme base) (scheme write) (srfi 1) (srfi 95))

;; Who is seen first by the doctor? The most urgent, and of two the one who
;; has waited longer. A record type holds a patient, and SRFI 95 sorts.
(define-record-type patient
  (make-patient name urgent waiting)
  patient?
  (name patient-name)
  (urgent patient-urgent)     ; from 1, a cold, to 5, an emergency
  (waiting patient-waiting))  ; in minutes

(define room
  (list (make-patient "Ada, a cough" 1 95)
        (make-patient "Ben, a broken arm" 3 20)
        (make-patient "Cleo, chest pain" 5 2)
        (make-patient "Dan, a cut" 3 45)))

(define (before? a b)
  (or (> (patient-urgent a) (patient-urgent b))
      (and (= (patient-urgent a) (patient-urgent b))
           (> (patient-waiting a) (patient-waiting b)))))

(for-each (lambda (p) (display (patient-name p)) (newline))
          (sort room before?))

(display "Minutes waited in all: ")
(fold + 0 (map patient-waiting room))
