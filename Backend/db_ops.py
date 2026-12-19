# db_ops.py – Supabase CRUD helpers (replaces SQLAlchemy session usage)

from typing import Optional, Any
from database import get_supabase


def _one(data: list) -> Optional[dict]:
    return data[0] if data else None


def get_user_by_email(email: str) -> Optional[dict]:
    r = get_supabase().table("users").select("*").eq("email", email).execute()
    return _one(r.data)


def get_user_by_id(user_id: int) -> Optional[dict]:
    r = get_supabase().table("users").select("*").eq("id", user_id).execute()
    return _one(r.data)


def create_user(email: str, display_id: str, user_type: str = "personal", company_id: Optional[int] = None) -> dict:
    payload = {"email": email, "display_id": display_id, "user_type": user_type or "personal"}
    if company_id is not None:
        payload["company_id"] = company_id
    # Default display_name = first part of email (before @). User can change it later via /api/profile.
    try:
        local_part = (email or "").split("@", 1)[0].strip()
        if local_part:
            payload["display_name"] = local_part
    except Exception:
        pass
    r = get_supabase().table("users").insert(payload).execute()
    return r.data[0]


def update_user_profile(
    email: str,
    *,
    display_name: Optional[str] = None,
    profile_photo: Optional[str] = None,
) -> Optional[dict]:
    """Update display_name and/or profile_photo for the user. Pass None to leave a field unchanged.
    Pass an empty string for profile_photo to clear it. Returns the updated user row."""
    if not email:
        return None
    patch: dict = {}
    if display_name is not None:
        patch["display_name"] = display_name
    if profile_photo is not None:
        patch["profile_photo"] = profile_photo or None
    if not patch:
        return get_user_by_email(email)
    r = get_supabase().table("users").update(patch).eq("email", email).execute()
    return _one(r.data) or get_user_by_email(email)


def get_or_create_company(domain: str) -> Optional[dict]:
    r = get_supabase().table("companies").select("*").eq("domain", domain).execute()
    if r.data:
        return r.data[0]
    ins = get_supabase().table("companies").insert({"domain": domain}).execute()
    return ins.data[0] if ins.data else None


def get_next_display_id(mode: str) -> str:
    prefix = "A" if (mode or "").strip().lower() == "personal" else "C"
    r = get_supabase().table("users").select("display_id").like("display_id", f"{prefix}%").execute()
    max_num = 0
    for row in r.data or []:
        did = row.get("display_id") or ""
        if did.startswith(prefix) and len(did) > 1:
            try:
                n = int(did[1:])
                if n > max_num:
                    max_num = n
            except ValueError:
                pass
    return prefix + str(max_num + 1)


def get_chat_by_user_and_name(user_id: int, chat_name: str) -> Optional[dict]:
    r = get_supabase().table("chats").select("*").eq("user_id", user_id).eq("name", chat_name).execute()
    return _one(r.data)


def get_chat_by_id(chat_id: int) -> Optional[dict]:
    r = get_supabase().table("chats").select("*").eq("id", chat_id).execute()
    return _one(r.data)


def create_chat(user_id: int, name: str, display_id: str) -> dict:
    r = get_supabase().table("chats").insert({"user_id": user_id, "name": name, "display_id": display_id}).execute()
    return r.data[0]


def add_message(chat_id: int, role: str, content: str, display_id: Optional[str] = None) -> dict:
    payload = {"chat_id": chat_id, "role": role, "content": content}
    if display_id is not None:
        payload["display_id"] = display_id
    r = get_supabase().table("messages").insert(payload).execute()
    return r.data[0]


def get_messages_for_chat(chat_id: int) -> list:
    r = get_supabase().table("messages").select("*").eq("chat_id", chat_id).order("id").execute()
    return r.data or []


def update_messages_display_id(chat_id: int, display_id: str) -> None:
    get_supabase().table("messages").update({"display_id": display_id}).eq("chat_id", chat_id).execute()


def update_messages_display_id_batch(chat_id: int, display_id: str) -> None:
    """
    Update all message display_ids for a chat in a single batch operation.
    Uses Supabase batch update for efficiency - much faster than individual updates.
    
    Args:
        chat_id: The chat ID whose messages to update
        display_id: The new display_id to set for all messages
    """
    get_supabase().table("messages").update({"display_id": display_id}).eq("chat_id", chat_id).execute()



def get_chats_by_user_id(user_id: int) -> list:
    r = get_supabase().table("chats").select("id, name, user_id, display_id").eq("user_id", user_id).order("id", desc=False).execute()
    return [c for c in (r.data or []) if not str(c.get("name") or "").startswith("__hidden__:")]


def get_next_short_chat_name(user_id: int) -> str:
    """Return next available name like 'Chat 1', 'Chat 2', ... for the user's chats."""
    chats = get_chats_by_user_id(user_id)
    max_n = 0
    prefix = "Chat "
    for c in chats:
        name = (c.get("name") or "").strip()
        if name.startswith(prefix) and len(name) > len(prefix):
            try:
                n = int(name[len(prefix):])
                if n > max_n:
                    max_n = n
            except ValueError:
                pass
    return prefix + str(max_n + 1)


def update_chat_name(user_id: int, old_name: str, new_name: str) -> None:
    get_supabase().table("chats").update({"name": new_name}).eq("user_id", user_id).eq("name", old_name).execute()


def hide_chat_for_user(user_id: int, chat_name: str) -> bool:
    """Soft-hide a chat from the user's account without ever deleting it or its messages from the DB."""
    import time
    chat = get_chat_by_user_and_name(user_id, chat_name)
    if not chat:
        return False
    hidden_name = f"__hidden__:{int(time.time())}:{chat_name}"
    get_supabase().table("chats").update({"name": hidden_name}).eq("id", chat["id"]).eq("user_id", user_id).execute()
    return True


def update_chat_ownership(chat_id: int, user_id: int, display_id: str) -> None:
    get_supabase().table("chats").update({"user_id": user_id, "display_id": display_id}).eq("id", chat_id).execute()


# ---------- Documents & RAG ----------
def get_document_chunks_company(company_id: int) -> list:
    docs = get_supabase().table("documents").select("id").eq("company_id", company_id).execute()
    doc_ids = [d["id"] for d in (docs.data or [])]
    if not doc_ids:
        return []
    r = get_supabase().table("document_chunks").select("*").in_("document_id", doc_ids).execute()
    return r.data or []


def get_document_chunks_personal(user_id: int, chat_id: Optional[int]) -> list:
    # User's docs where chat_id is null (global) or chat_id = this chat
    docs = get_supabase().table("documents").select("id, chat_id").eq("user_id", user_id).execute()
    rows = docs.data or []
    doc_ids = [d["id"] for d in rows if d.get("chat_id") is None or d.get("chat_id") == chat_id]
    if not doc_ids:
        return []
    r = get_supabase().table("document_chunks").select("*").in_("document_id", doc_ids).execute()
    return r.data or []


def get_document_chunks_chat_scoped(user_id: int, chat_id: int) -> list:
    """Personal docs attached only to this chat (excludes global uploads and other chats)."""
    docs = get_supabase().table("documents").select("id").eq("user_id", user_id).eq("chat_id", chat_id).is_("company_id", "null").execute()
    doc_ids = [d["id"] for d in (docs.data or [])]
    if not doc_ids:
        return []
    r = get_supabase().table("document_chunks").select("*").in_("document_id", doc_ids).execute()
    return r.data or []


def get_document_chunks_global_scoped(user_id: int) -> list:
    """Personal global docs only (no chat_id, not company)."""
    docs = get_supabase().table("documents").select("id").eq("user_id", user_id).is_("chat_id", "null").is_("company_id", "null").execute()
    doc_ids = [d["id"] for d in (docs.data or [])]
    if not doc_ids:
        return []
    r = get_supabase().table("document_chunks").select("*").in_("document_id", doc_ids).execute()
    return r.data or []


def create_document(name: str, user_id: int, display_id: str, chat_id: Optional[int] = None, company_id: Optional[int] = None) -> dict:
    payload = {"name": name, "user_id": user_id, "display_id": display_id}
    if chat_id is not None:
        payload["chat_id"] = chat_id
    if company_id is not None:
        payload["company_id"] = company_id
    r = get_supabase().table("documents").insert(payload).execute()
    return r.data[0]


def update_document_file_path(document_id: int, file_path: str) -> None:
    get_supabase().table("documents").update({"file_path": file_path}).eq("id", document_id).execute()


def insert_document_chunk(document_id: int, content: str, embedding: str) -> dict:
    r = get_supabase().table("document_chunks").insert({"document_id": document_id, "content": content, "embedding": embedding}).execute()
    return r.data[0]


def get_document_by_id(document_id: int) -> Optional[dict]:
    r = get_supabase().table("documents").select("*").eq("id", document_id).execute()
    return _one(r.data)


def delete_document_chunks_by_document_id(document_id: int) -> None:
    get_supabase().table("document_chunks").delete().eq("document_id", document_id).execute()


def delete_document_by_id(document_id: int) -> None:
    get_supabase().table("documents").delete().eq("id", document_id).execute()


def get_documents_global(user_id: int) -> list:
    r = get_supabase().table("documents").select("*").eq("user_id", user_id).is_("chat_id", "null").is_("company_id", "null").execute()
    return r.data or []


def get_documents_by_chat(user_id: int, chat_id: int) -> list:
    r = get_supabase().table("documents").select("*").eq("user_id", user_id).eq("chat_id", chat_id).execute()
    return r.data or []


def get_documents_by_user(user_id: int) -> list:
    """Return all personal/global and chat-scoped documents for a user in one query."""
    r = get_supabase().table("documents").select("id, name, file_path, chat_id, company_id, display_id").eq("user_id", user_id).execute()
    return r.data or []


def get_documents_by_company(company_id: int) -> list:
    r = get_supabase().table("documents").select("*").eq("company_id", company_id).execute()
    return r.data or []


# ---------- Companies ----------
def get_company_by_id(company_id: int) -> Optional[dict]:
    r = get_supabase().table("companies").select("*").eq("id", company_id).execute()
    return _one(r.data)


def update_company_show_doc_count(company_id: int, show: bool) -> None:
    get_supabase().table("companies").update({"show_doc_count_to_employees": 1 if show else 0}).eq("id", company_id).execute()


def count_documents_by_company(company_id: int) -> int:
    r = get_supabase().table("documents").select("id").eq("company_id", company_id).execute()
    return len(r.data or [])


# ---------- Admins ----------
def is_admin(email: str) -> bool:
    if not (email or str(email).strip()):
        return False
    r = get_supabase().table("admins").select("id").eq("email", email.strip().lower()).execute()
    return len(r.data or []) > 0


def get_all_admins() -> list:
    r = get_supabase().table("admins").select("email").execute()
    return [a["email"] for a in (r.data or [])]


def add_admin_by_email(email: str) -> None:
    get_supabase().table("admins").insert({"email": email.strip().lower()}).execute()


def get_admin_by_email(email: str) -> Optional[dict]:
    r = get_supabase().table("admins").select("*").eq("email", email.strip().lower()).execute()
    return _one(r.data)


def remove_admin_by_email(email: str) -> None:
    get_supabase().table("admins").delete().eq("email", email.strip().lower()).execute()


# ---------- Admin database dump ----------
def get_all_users() -> list:
    r = get_supabase().table("users").select("id, email, display_id, user_type, company_id").execute()
    return r.data or []


def get_all_chats() -> list:
    r = get_supabase().table("chats").select("id, name, user_id, display_id").execute()
    return r.data or []


def get_all_messages() -> list:
    r = get_supabase().table("messages").select("id, role, content, chat_id, display_id").execute()
    return r.data or []


def get_all_documents() -> list:
    r = get_supabase().table("documents").select("id, name, file_path, user_id, company_id, chat_id, display_id").execute()
    return r.data or []


def get_all_document_chunks() -> list:
    r = get_supabase().table("document_chunks").select("id, document_id, content").execute()
    return r.data or []


# ---------- User API keys (external chatbots) ----------
def insert_user_api_key(
    user_id: int,
    scope: str,
    chat_id: Optional[int],
    lookup_id: str,
    key_hash: str,
    label: Optional[str] = None,
) -> dict:
    payload: dict[str, Any] = {
        "user_id": user_id,
        "scope": scope,
        "lookup_id": lookup_id,
        "key_hash": key_hash,
    }
    if label:
        payload["label"] = label
    if scope == "chat" and chat_id is not None:
        payload["chat_id"] = chat_id
    r = get_supabase().table("user_api_keys").insert(payload).execute()
    return r.data[0]


def get_user_api_key_by_lookup_id(lookup_id: str) -> Optional[dict]:
    r = (
        get_supabase()
        .table("user_api_keys")
        .select("*")
        .eq("lookup_id", lookup_id)
        .is_("revoked_at", "null")
        .execute()
    )
    return _one(r.data)


def list_user_api_keys(user_id: int) -> list:
    r = (
        get_supabase()
        .table("user_api_keys")
        .select("id, user_id, scope, chat_id, lookup_id, label, created_at, revoked_at")
        .eq("user_id", user_id)
        .order("id", desc=True)
        .execute()
    )
    return r.data or []


def revoke_user_api_key(user_id: int, key_id: int) -> bool:
    from datetime import datetime, timezone

    chk = (
        get_supabase()
        .table("user_api_keys")
        .select("id")
        .eq("id", key_id)
        .eq("user_id", user_id)
        .is_("revoked_at", "null")
        .execute()
    )
    if not chk.data:
        return False
    ts = datetime.now(timezone.utc).isoformat()
    get_supabase().table("user_api_keys").update({"revoked_at": ts}).eq("id", key_id).execute()
    return True


def get_all_user_api_keys() -> list:
    r = (
        get_supabase()
        .table("user_api_keys")
        .select("id, user_id, scope, chat_id, label, created_at, revoked_at")
        .order("id", desc=True)
        .execute()
    )
    return r.data or []


# ---------- Public contact form (/contact → admin Database tab) ----------
def insert_contact_submission(
    name: str,
    email: str,
    category: str,
    message: str,
) -> dict:
    payload = {
        "name": name,
        "email": email,
        "category": category,
        "message": message,
    }
    r = get_supabase().table("contact_submissions").insert(payload).execute()
    if r.data:
        return r.data[0]
    return {}


def get_all_contact_submissions() -> list:
    r = (
        get_supabase()
        .table("contact_submissions")
        .select("id, created_at, name, email, category, message")
        .order("id", desc=True)
        .execute()
    )
    return r.data or []


# ---------- Optimized Message Retrieval ----------
def get_messages_for_chat_optimized(
    chat_id: int,
    limit: Optional[int] = None,
    offset: int = 0
) -> tuple[list[dict], int]:
    """
    Retrieve messages with performance optimizations.
    
    Optimizations:
    - Uses composite index (chat_id, id) for fast queries
    - Selects only required columns (id, role, content, display_id)
    - Orders by id in database (not in application)
    - Supports pagination with limit and offset
    
    Args:
        chat_id: The chat ID to retrieve messages for
        limit: Optional maximum number of messages to return
        offset: Number of messages to skip (for pagination)
    
    Returns:
        Tuple of (messages list, total_count)
    """
    # Get total count first
    count_result = get_supabase().table("messages").select("id", count="exact").eq("chat_id", chat_id).execute()
    total_count = count_result.count if hasattr(count_result, 'count') else len(count_result.data or [])
    
    # Build query with selective columns
    query = get_supabase().table("messages").select("id, role, content, display_id").eq("chat_id", chat_id).order("id", desc=False)
    
    # Apply pagination if specified
    if limit is not None:
        query = query.limit(limit)
    if offset > 0:
        query = query.range(offset, offset + (limit - 1) if limit else offset + 999)
    
    result = query.execute()
    messages = result.data or []
    
    return (messages, total_count)
