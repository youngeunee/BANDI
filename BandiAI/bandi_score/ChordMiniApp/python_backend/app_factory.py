"""
Flask application factory for ChordMini.

This module implements the application factory pattern, creating and configuring
Flask applications with proper separation of concerns.
"""

from flask import Flask
from typing import Optional

# Import compatibility patches first
import compat

# Import configuration
from config import get_config

# Import extensions
from extensions import init_extensions

# Import error handlers
from error_handlers import register_error_handlers, register_custom_error_handlers

# Import utilities
from utils.logging import log_info, log_debug, is_debug_enabled


def create_app(config_name: Optional[str] = None) -> Flask:
    """
    Create and configure Flask application using the application factory pattern.

    Args:
        config_name: Configuration name ('development', 'production', 'testing')
                    If None, auto-detect from environment

    Returns:
        Configured Flask application instance
    """
    # Apply compatibility patches before any heavy imports
    compat.apply_all()

    # Create Flask application
    app = Flask(__name__, template_folder='templates')

    # Load configuration
    config = get_config(config_name)
    app.config.from_object(config)

    log_info(f"Creating Flask app with config: {config.__class__.__name__}")

    # Initialize extensions
    init_extensions(app, config)

    # Register error handlers
    register_error_handlers(app)
    register_custom_error_handlers(app)

    # Register blueprints
    register_blueprints(app, config)

    # Initialize service container
    init_services(app, config)

    log_info("Flask application created successfully")

    return app


def register_blueprints(app: Flask, config) -> None:
    """
    Register all blueprints with the Flask application.

    Args:
        app: Flask application instance
        config: Configuration object
    """
    # Keep only health/chords/lyrics/melody endpoints.
    # Optional imports are used because some branches may not contain every blueprint yet.
    from blueprints.health import health_bp
    app.register_blueprint(health_bp)

    try:
        from blueprints.chords import chords_bp
        app.register_blueprint(chords_bp)
    except Exception as e:
        log_info(f"Chords blueprint skipped: {e}")

    try:
        from blueprints.lyrics import lyrics_bp
        app.register_blueprint(lyrics_bp)
    except Exception as e:
        log_info(f"Lyrics blueprint skipped: {e}")

    try:
        from blueprints.melody import melody_bp
        app.register_blueprint(melody_bp)
    except Exception as e:
        log_info(f"Melody blueprint skipped: {e}")

    log_info("Blueprints registered successfully")


def init_services(app: Flask, config) -> None:
    """
    Initialize service container with dependency injection.

    Args:
        app: Flask application instance
        config: Configuration object
    """
    # Setup model paths for imports
    from utils.paths import setup_model_paths
    setup_model_paths()

    # Create a simple service container
    services = {}

    # Initialize guitar/chord extraction service
    try:
        from services.audio.chord_recognition_service import ChordRecognitionService
        services['chord_recognition'] = ChordRecognitionService()
        log_info("Chord recognition service initialized")
    except Exception as e:
        log_info(f"Failed to initialize chord recognition service: {e}")
        # Create a dummy service that returns errors
        services['chord_recognition'] = None

    # Initialize lyrics service
    try:
        from services.lyrics.orchestrator import LyricsOrchestrator
        services['lyrics'] = LyricsOrchestrator(config)
        log_info("Lyrics service initialized")
    except Exception as e:
        log_info(f"Failed to initialize lyrics service: {e}")
        # Create a dummy service that returns errors
        services['lyrics'] = None

    # Melody service is optional and may be implemented via bandi_score.melody
    services['melody'] = None



    # Store services in app extensions
    app.extensions['services'] = services

    log_info("Service container initialized")
