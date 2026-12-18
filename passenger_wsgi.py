# -*- coding: utf-8 -*-
"""WSGI entry point for cPanel "Setup Python App" (Phusion Passenger).

In cPanel set:  Application startup file = passenger_wsgi.py
                Application Entry point  = application
"""
import os
import sys

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from qorlith import create_app  # noqa: E402

application = create_app()
