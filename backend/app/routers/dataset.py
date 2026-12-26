from __future__ import annotations

from fastapi import APIRouter, File, Form, HTTPException, Response, UploadFile, status

from app.services.car_dataset import (
    CarDatasetRecord,
    car_dataset_store,
    generate_initial_car_record,
)

router = APIRouter(prefix="/dataset", tags=["Car Reference Dataset & Excel Export"])


@router.post("/generate-3d-anchors", response_model=CarDatasetRecord)
async def generate_3d_anchors_from_car_image(
    file: UploadFile = File(...),
    brand_hint: str = Form(default=""),
    model_hint: str = Form(default=""),
    type_hint: str = Form(default=""),
    body_style: str = Form(default="standard"),
    year: int = Form(default=2025),
) -> CarDatasetRecord:
    """Upload an original car image, map/generate its 3D model, and auto-annotate all 24 semantic anchors."""
    content = await file.read()
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image exceeds 15MB")
    return generate_initial_car_record(
        filename=file.filename or "original_car.png",
        image_bytes=content,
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
