"""User avatar choice (shown in the Nova top bar and sidebar).

Only small, validated identifiers are stored - never images or free text.
"""

from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field

HexColour = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]


class _Base(BaseModel):
    model_config = ConfigDict(extra="forbid")


class InitialsAvatar(_Base):
    kind: Literal["initials"]
    colors: list[HexColour] = Field(min_length=1, max_length=2)


class CharacterAvatar(_Base):
    kind: Literal["character"]
    id: str = Field(pattern=r"^[a-z0-9-]{1,24}$")


class MutantAvatar(_Base):
    kind: Literal["mutant"]
    seed: str = Field(pattern=r"^[a-z0-9]{1,16}$")


Avatar = Annotated[Union[InitialsAvatar, CharacterAvatar, MutantAvatar], Field(discriminator="kind")]


class AvatarUpdate(_Base):
    avatar: Avatar
