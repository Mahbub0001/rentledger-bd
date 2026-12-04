from app.core.exceptions import ConflictError, UnauthorizedError
from app.core.security import create_access_token, hash_password, verify_password
from app.modules.auth.models import User
from app.modules.auth.repositories import UserRepository
from app.modules.auth.schemas import (
    TokenResponse,
    UserLoginRequest,
    UserRegisterRequest,
    UserResponse,
)


class AuthService:
    def __init__(self, repo: UserRepository) -> None:
        self.repo = repo

    async def register(self, payload: UserRegisterRequest) -> User:
        email = payload.email.strip().lower()
        existing = await self.repo.get_by_email(email)
        if existing is not None:
            raise ConflictError("Email is already registered")

        return await self.repo.create(
            full_name=payload.full_name.strip(),
            email=email,
            hashed_password=hash_password(payload.password),
            role=payload.role,
        )

    async def login(self, payload: UserLoginRequest) -> TokenResponse:
        email = payload.email.strip().lower()
        user = await self.repo.get_by_email(email)
        if user is None or not verify_password(payload.password, user.hashed_password):
            raise UnauthorizedError("Invalid email or password")

        token = create_access_token(subject=user.id, role=user.role)
        return TokenResponse(
            access_token=token,
            user=UserResponse.model_validate(user),
        )
