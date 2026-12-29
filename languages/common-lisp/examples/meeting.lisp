;; What happens when two animals meet? A method can depend on both of them,
;; not only on the first as in most other languages.

(defclass animal () ())
(defclass cat (animal) ())
(defclass dog (animal) ())
(defclass mouse (animal) ())

(defgeneric meet (a b)
  (:documentation "What happens when A comes upon B."))

(defmethod meet ((a animal) (b animal)) "nothing")
(defmethod meet ((a cat) (b mouse)) "it hunts")
(defmethod meet ((a mouse) (b cat)) "it hides")
(defmethod meet ((a dog) (b cat)) "it barks")
(defmethod meet ((a cat) (b dog)) "it hisses")
(defmethod meet ((a dog) (b dog)) "they play")

(let ((kinds '(cat dog mouse)))
  (format t "~7@t~{~(~10a~)~}~%" kinds)
  (dolist (a kinds)
    (format t "~(~6a~) ~{~10a~}~%" a
            (loop for b in kinds
                  collect (meet (make-instance a) (make-instance b))))))
