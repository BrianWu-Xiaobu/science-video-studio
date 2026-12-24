from typing import Literal
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
    PrivateAttr,
    HttpUrl,
    TypeAdapter,
)

Mode = Literal["research", "script", "idea", "topic", "rewrite", "save"]
Status = Literal[
    "saved", "generating", "ready", "accepted", "rejected", "failed", "interrupted"
]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Fact(Strict):
    claim: str = Field(min_length=4, max_length=700)
    label: str = Field(min_length=2, max_length=240)
    locator: str = Field(min_length=2, max_length=500)
    url: str = Field(max_length=1800)

    @model_validator(mode="after")
    def valid_url(self):
        u = TypeAdapter(HttpUrl).validate_python(self.url)
        if (
            u.scheme != "https"
            or not u.host
            or "." not in u.host
            or u.username
            or u.password
        ):
            raise ValueError("source")
        self.url = str(u)
        return self


class Section(Strict):
    title: str = Field(min_length=1, max_length=150)
    detail: str = Field(min_length=2, max_length=1200)
    seconds: int = Field(ge=1, le=3600)
    source: int = Field(ge=0, le=10)

    @model_validator(mode="after")
    def content(self):
        if not self.title.strip() or len(self.detail.strip()) < 2:
            raise ValueError("empty")
        return self


class Structure(Strict):
    version: int
    outline: list[Section] = Field(min_length=2, max_length=30)
    confirm: bool = False
    consent: bool = False


class Input(Strict):
    _approved: dict | None = PrivateAttr(default=None)
    web_consent: bool = False
    text: str = Field(min_length=1, max_length=18000)
    mode: Mode
    consent: bool = False
    instruction: str = Field(default="", max_length=500)
    line: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_request(self):
        if not self.text.strip() or "\x00" in self.text:
            raise ValueError("empty")
        if (self.mode == "research") != self.web_consent:
            raise ValueError("web consent")
        if self.mode != "save" and not self.consent:
            raise ValueError("consent")
        if self.mode != "rewrite" and (self.line is not None or self.instruction):
            raise ValueError("range")
        if self.line is not None:
            parts = self.text.split("\n")
            if self.line >= len(parts) or not parts[self.line].strip():
                raise ValueError("range")
        return self

    def excerpt(self):
        return self.text if self.line is None else self.text.split("\n")[self.line]

    def apply(self, replacement: str):
        if self.line is None:
            return replacement
        lines = self.text.split("\n")
        lines[self.line] = replacement
        return "\n".join(lines)


class Point(Strict):
    title: str = Field(min_length=1, max_length=180)
    detail: str = Field(min_length=1, max_length=1200)


class Research(Strict):
    summary: str = Field(min_length=4, max_length=600)
    facts: list[Fact] = Field(min_length=2, max_length=10)
    points: list[Point] = Field(min_length=2, max_length=8)
    checks: list[str] = Field(min_length=1, max_length=8)
    outline: list[Section] = Field(min_length=2, max_length=30)

    @model_validator(mode="after")
    def evidence(self):
        if (
            len({f.url.split("#")[0] for f in self.facts}) < 2
            or any(s.source > len(self.facts) for s in self.outline)
            or not any(s.source for s in self.outline)
            or not all(c.strip() for c in self.checks)
        ):
            raise ValueError("evidence")
        return self


class Scene(Strict):
    narration: str = Field(min_length=5, max_length=3500)
    visual: str = Field(min_length=1, max_length=500)


class Manuscript(Strict):
    title: str = Field(min_length=2, max_length=110)
    scenes: list[Scene] = Field(min_length=2, max_length=30)
    checks: list[str] = Field(min_length=1, max_length=5)


class Reference(Strict):
    label: str
    url: str


class ModelText(Strict):
    summary: str = Field(min_length=1, max_length=600)
    points: list[Point] = Field(max_length=12)
    revision: str = Field(max_length=26000)


class Result(ModelText):
    facts: list[Fact] = Field(default_factory=list)
    outline: list[Section] = Field(default_factory=list)
    script_id: str | None = None
    scenes: list[Scene] = Field(default_factory=list)
    checks: list[str] = Field(default_factory=list)
    references: list[Reference] = Field(default_factory=list)


class Decision(Strict):
    accept: bool
    index: int | None = Field(default=None, ge=0)


class Summary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    status: Status
    mode: Mode
    updated: int


class Project(Summary):
    text: str
    line: int | None
    instruction: str
    result: Result | None
    error: str | None
    choice: int | None
    parent: str | None = None
