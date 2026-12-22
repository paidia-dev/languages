;; Classes, and methods chosen by the classes of their arguments.

(defclass shape ()
  ((name :initarg :name :reader name-of)))

(defclass circle (shape)
  ((radius :initarg :radius :reader radius)))

(defclass rectangle (shape)
  ((width :initarg :width :reader width)
   (height :initarg :height :reader height)))

(defgeneric area (shape)
  (:documentation "The area of SHAPE."))

(defmethod area ((shape circle))
  (* pi (expt (radius shape) 2)))

(defmethod area ((shape rectangle))
  (* (width shape) (height shape)))

(defmethod print-object ((shape shape) stream)
  (print-unreadable-object (shape stream)
    (format stream "~a, area ~,2f" (name-of shape) (area shape))))

;; An :around method wraps those of the classes above.
(defclass doubled (rectangle) ())

(defmethod area :around ((shape doubled))
  (* 2 (call-next-method)))

(list (make-instance 'circle :name "circle" :radius 1)
      (make-instance 'rectangle :name "rectangle" :width 2 :height 3/2)
      (make-instance 'doubled :name "doubled" :width 2 :height 3/2))
