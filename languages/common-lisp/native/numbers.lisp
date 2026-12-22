;;;; Operations on numbers, each with its values or its error (modules/languages/common-lisp.nix,
;;;; checks.common-lisp-native). Of `long-float' nothing: it has 113 bits here and 64 there.

(setf *print-pretty* nil)

(defmacro try (&rest forms)
  `(progn
     ,@(loop for form in forms collect
         `(format t "~s -> ~a~%" ',form
                  (handler-case (prin1-to-string (multiple-value-list ,form))
                    (error (condition) (type-of condition)))))))

;; In variables, or the compiler computes them.
(defvar zero 0.0) (defvar dzero 0d0) (defvar big 1e38) (defvar dbig 1d308) (defvar neg -1.0)
(defvar tiny 1e-38) (defvar dtiny 1d-308) (defvar none 0) (defvar inf ext:single-float-positive-infinity)

;; Division by zero, overflow and what has no value.
(try (/ 1.0 zero) (/ 1d0 dzero) (/ -1.0 zero) (/ zero zero) (/ dzero dzero) (/ 1 none) (/ 5/3 dzero)
     (/ zero) (/ none) (* big 100.0) (* dbig 100d0) (+ dbig dbig) (- (- dbig) dbig) (* big big -1)
     (expt big 2) (expt none -1) (expt zero -1) (exp 1000.0) (exp 1000d0) (log none) (log zero)
     (log dzero) (log neg) (atanh 1.0) (atanh -1d0) (sqrt neg) (sqrt -4d0) (sinh 1000.0) (cosh 1000d0)
     (atan zero zero) (incf big big) (1+ dbig))
(try (floor 1.0 zero) (floor 1 none) (ceiling 1 none) (truncate 1d0 dzero) (round 1 none)
     (mod 5 none) (rem 5.0 zero) (ffloor 1.0 zero) (floor 1/2 none)
     (truncate inf) (floor inf 2.0))
(try (coerce (expt 10 50) 'single-float) (coerce (expt 10 400) 'double-float)
     (coerce 1d300 'single-float) (float (expt 10 39) 1.0) (float (/ (expt 10 400) 3) 1d0)
     (scale-float 1.0 1000) (read-from-string "1.0e39") (read-from-string "1.0d309")
     (rational inf) (coerce dtiny 'single-float) (* tiny tiny) (* dtiny dtiny))
;; Infinities and what is made of them are quiet.
(try inf (+ inf 1) (- inf) (* 2 inf) (/ 1.0 inf) (< 1 inf) (= inf inf) (max 1.0 inf)
     (aref (make-array 2 :initial-element inf) 1) (list inf))

;; What native code computes, to the last digit.
(try (float 1/3) (float 10/3 1d0) (rational 0.1) (rationalize 0.1) (+ 0.1 0.2) (+ 0.1d0 0.2d0)
     (sin 1d0) (cos 1d0) (tan 1d0) (exp 1d0) (log 2d0) (log 8 2) (log 100 10) (sqrt 2d0) (sqrt 16)
     (atan 1 0) (atan 1d0 2d0) (expt 2 0.5) (expt 2.0 10) (expt 2/3 5) (expt 1.1d0 100)
     (expt neg 0.5) (exp #c(0 1)) (* #c(1 2) #c(3 4)) (abs #c(3 4)) (phase -1)
     (coerce pi 'double-float) (isqrt (expt 10 40)))
(try (expt 2 200) (expt 3 100) (/ (expt 7 30) (expt 14 20)) (gcd (expt 6 20) (expt 10 15))
     (lcm 21 6) (floor (expt 10 30) 7) (ash 1 100) (ash (expt 2 100) -98) (logand -1 (expt 2 70))
     (integer-length (expt 2 64)) (logcount (1- (expt 2 90))) (parse-integer "ffffffffffff" :radix 16)
     (1+ 536870911) (* 536870911 536870911) (- (expt 2 31)) (* 65536 65536) (+ 2147483647 1)
     (loop with n = 1 for i from 1 to 30 do (setf n (* n i)) finally (return n)))
(try (floor 7 2) (floor -7 2) (truncate -7 2) (round 5/2) (round 2.5) (round -3.5) (ceiling 7.2)
     (ffloor 5.5) (mod -7 3) (rem -7 3) (mod -7.5 2) (decode-float 1.5) (integer-decode-float 1d-3)
     (float-digits 1d0) (float-radix 1.0) most-positive-single-float most-positive-double-float
     least-positive-double-float single-float-epsilon double-float-negative-epsilon)
(try (= 1 1.0) (eql 1 1.0) (equalp 1 1.0) (< 1/3 0.3333) (= 1/3 (float 1/3)) (max 1 2.0) (min 1 2.0)
     (zerop -0.0) (minusp -0.0) (eql 0.0 -0.0) (- zero) (type-of 1/2) (numerator 6/4))
(try (format nil "~,2f ~e ~g ~$" 3.14159 12345.678 0.00001 2.5) (format nil "~10,3f|~8,2e" 2/3 1d10)
     (format nil "~r ~:r ~@r ~b ~x ~36r" 1999 21 1999 10 255 35) (format nil "~:d ~+d" 1234567 5)
     (format nil "~f ~f" 1d100 1d-10) (princ-to-string 1d23) (princ-to-string 1.0e-5)
     (princ-to-string 123456789.0) (prin1-to-string 0.1d0) (read-from-string "1/3")
     (read-from-string "#x-ff") (read-from-string "1e10") (read-from-string "1.5d0"))
