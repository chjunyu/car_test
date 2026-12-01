from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "BioMorph Garage API"
    api_prefix: str = "/api/v1"

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""

    vlm_api_url: str = ""
    vlm_api_key: str = ""
    vlm_model: str = "gemini-2.5-flash"

    colab_heartbeat_secret: str = "dev-colab-secret-change-me"
    colab_heartbeat_ttl_seconds: int = 60

    cors_origins: str = "http://localhost:3000"

    @property
    def is_supabase_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_role_key)

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
