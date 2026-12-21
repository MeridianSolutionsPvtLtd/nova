"""Avatar choice is validated strictly and saved on the user record."""

import pytest
from pydantic import ValidationError

from nova.auth.avatar import AvatarUpdate


@pytest.mark.parametrize("avatar", [
    {"kind": "initials", "colors": ["#7c5cff", "#22d3ee"]},
    {"kind": "character", "id": "robot"},
    {"kind": "mutant", "seed": "k3x9a1zq"},
])
def test_valid_avatars(avatar):
    assert AvatarUpdate(avatar=avatar).avatar.model_dump() == avatar


@pytest.mark.parametrize("avatar", [
    {"kind": "image", "url": "https://example.com/a.png"},
    {"kind": "initials", "colors": ["red"]},
    {"kind": "initials", "colors": ["#000000", "#111111", "#222222"]},
    {"kind": "character", "id": "<script>"},
    {"kind": "mutant", "seed": "x" * 40},
    {"kind": "mutant", "seed": "abc", "extra": 1},
])
def test_invalid_avatars_rejected(avatar):
    with pytest.raises(ValidationError):
        AvatarUpdate(avatar=avatar)
