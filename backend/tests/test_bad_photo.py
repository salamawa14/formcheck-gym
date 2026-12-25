"""A photo the server cannot read must give a clear message, not a server error."""

import pytest

from app.pose_engine import decode_image_bytes


def test_unreadable_photo_is_explained():
    with pytest.raises(ValueError, match="JPG or PNG"):
        decode_image_bytes(b"not an image")
