"""Manim's name for ManimGX: `import manim` and `from manim import *` give the module `manimgx`."""

import sys

import manimgx
from manimgx import *

sys.modules[__name__] = manimgx
