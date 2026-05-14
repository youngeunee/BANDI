import os

from app_factory import create_app
from utils.logging import log_info


app = create_app()


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5001))
    log_info(f"Starting Flask app on port {port}")
    log_info("App is ready to serve requests")
    app.run(host='0.0.0.0', port=port, debug=False)
