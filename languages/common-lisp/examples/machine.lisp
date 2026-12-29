;; A cat, as a table: what it does, and what makes it do something else. The
;; macro turns the table into a program, which "Expanded" shows.

(defmacro define-machine (name &body rows)
  "Defines NAME, a function from a state and an event to the next state."
  `(defun ,name (state event)
     (ecase state
       ,@(loop for (state . moves) in rows
               collect `(,state (case event
                                  ,@(loop for (event next) in moves
                                          collect `(,event ',next))
                                  (t ',state)))))))

(define-machine cat
  (asleep  (noise awake)  (food eating))
  (awake   (food eating)  (mouse hunting) (sun asleep))
  (eating  (noise awake)  (sun asleep))
  (hunting (mouse eating) (noise awake)))

(let ((state 'asleep))
  (dolist (event '(sun noise mouse noise mouse mouse sun))
    (let ((next (cat state event)))
      (format t "~(~8a ~6a → ~a~)~%" state event next)
      (setf state next))))
