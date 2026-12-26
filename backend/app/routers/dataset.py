from __future__ import annotations

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile, status

from app.services.car_dataset import (
    CarDatasetRecord,
    car_dataset_store,
    generate_initial_car_record,
)

router = APIRouter(prefix="/dataset", tags=["Car Reference Dataset & Excel Export"])


@router.post("/generate-3d-anchors", response_model=CarDatasetRecord)
async def generate_3d_anchors_from_car_images(
    front: UploadFile | None = File(default=None),
    rear: UploadFile | None = File(default=None),
    side_left: UploadFile | None = File(default=None),
    side_right: UploadFile | None = File(default=None),
    front_34: UploadFile | None = File(default=None),
    top_roof: UploadFile | None = File(default=None),
    file: UploadFile | None = File(default=None),
    brand_hint: str = Form(default=""),
    model_hint: str = Form(default=""),
    type_hint: str = Form(default=""),
    body_style: str = Form(default="standard"),
    year: int = Form(default=2025),
) -> CarDatasetRecord:
    """Upload multi-angle original car photos (up to 6 views), map/generate 3D model, and auto-annotate all 49 exterior anchors."""
    angle_inputs = {
        "front": front,
        "rear": rear,
        "side_left": side_left,
        "side_right": side_right,
        "front_34": front_34,
        "top_roof": top_roof,
    }
    angle_files: dict[str, tuple[str, bytes]] = {}
    for angle_key, upload in angle_inputs.items():
        if upload is not None:
            content = await upload.read()
            if len(content) > 15 * 1024 * 1024:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"Image {angle_key} exceeds 15MB",
                )
            if content:
                angle_files[angle_key] = (upload.filename or f"{angle_key}.png", content)

    if not angle_files and file is not None:
        content = await file.read()
        if content:
            angle_files["front_34"] = (file.filename or "car.png", content)

    return generate_initial_car_record(
        angle_files=angle_files,
        brand_hint=brand_hint,
        model_hint=model_hint,
        type_hint=type_hint,
        body_style=body_style,
        year=year,
    )


@router.get("/records", response_model=list[CarDatasetRecord])
async def list_dataset_records() -> list[CarDatasetRecord]:
    """Return all saved car reference models in the training dataset."""
    return car_dataset_store.list_records()


@router.get("/records/{record_id}", response_model=CarDatasetRecord)
async def get_dataset_record(record_id: str) -> CarDatasetRecord:
    rec = car_dataset_store.get_record(record_id)
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Car dataset record not found")
    return rec


@router.post("/records", response_model=CarDatasetRecord)
async def save_dataset_record(record: CarDatasetRecord) -> CarDatasetRecord:
    """Confirm and save/update a labeled car model and sync car_dataset.xlsx."""
    return car_dataset_store.upsert_record(record)


@router.delete("/records/{record_id}")
async def delete_dataset_record(record_id: str) -> dict:
    ok = car_dataset_store.delete_record(record_id)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Car dataset record not found")
    return {"deleted": True, "record_id": record_id}


@router.get("/export/excel")
async def export_dataset_excel() -> Response:
    """Download the AI-training-ready Excel workbook (.xlsx) with car_dataset & anchors_long_format sheets."""
    xlsx_bytes = car_dataset_store.export_excel_bytes()
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="biomorph_car_dataset.xlsx"'},
    )


@router.post("/upload-glb", response_model=CarDatasetRecord)
async def upload_external_glb_model(
    file: UploadFile = File(...),
    brand_hint: str = Form(default=""),
    model_hint: str = Form(default=""),
    type_hint: str = Form(default="auto"),
    body_style: str = Form(default="standard"),
    year: int = Form(default=2025),
    primary_hex: str = Form(default="#1864C8"),
) -> CarDatasetRecord:
    """Import a photorealistic external .glb car model (Sketchfab / Blender, up to 60MB) and initialize 49 anchors."""
    from app.services.car_dataset import create_record_from_imported_glb

    content = await file.read()
    if len(content) > 60 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="GLB file exceeds 60MB")
    try:
        return create_record_from_imported_glb(
            filename=file.filename or "imported_car.glb",
            glb_bytes=content,
            brand_hint=brand_hint,
            model_hint=model_hint,
            type_hint=type_hint,
            body_style=body_style,
            year=year,
            primary_hex=primary_hex,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/models/{filename}")
async def serve_reconstructed_glb(filename: str) -> Response:
    """Serve a Colab Hunyuan3D-2mv reconstructed or imported .glb file saved in backend/app/data/generated_glbs/."""
    from app.services.car_dataset import GENERATED_GLBS_DIR

    safe_name = filename.replace("/", "").replace("\\", "").replace("..", "")
    target = GENERATED_GLBS_DIR / safe_name
    if not target.exists() or not target.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reconstructed GLB model not found")
    return Response(content=target.read_bytes(), media_type="model/gltf-binary")
