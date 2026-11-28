import re
from datetime import date, datetime
from decimal import Decimal

TOLERANCE = Decimal("1.00")
GROUPED_NUMBER = re.compile(
    r"(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3})"
    r"(?:\.[0-9]+)?"
)


def parse_decimal(value, *, money):
    if not isinstance(value, str) or len(value) > 32:
        raise ValueError("Enter a valid number.")
    value = value.strip()
    if money:
        value = re.sub(r"^(?:₹|INR|Rs\.?)\s*", "", value, flags=re.IGNORECASE)
    if not GROUPED_NUMBER.fullmatch(value):
        raise ValueError("Enter a valid number.")
    amount = Decimal(value.replace(",", ""))
    places = 2 if money else 6
    if amount.as_tuple().exponent < -places or amount > Decimal("999999999999"):
        raise ValueError(f"Use at most {places} decimal places and 12 integer digits.")
    return amount


def parse_date(value):
    if not isinstance(value, str) or len(value) > 32:
        raise ValueError("Enter a valid PO date.")
    value = value.strip()
    if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return date.fromisoformat(value).isoformat()
    for pattern in ("%d-%m-%Y", "%d/%m/%Y", "%d.%m.%Y", "%d %b %Y"):
        try:
            return datetime.strptime(value, pattern).date().isoformat()
        except ValueError:
            continue
    raise ValueError("Enter a valid PO date.")


def validate_po(payload):
    errors = {}
    warnings = []
    normalized = {"line_items": []}

    def text_field(source, key, path, max_length):
        value = source.get(key)
        if not isinstance(value, str) or not value.strip() or len(value) > max_length or "\0" in value:
            errors[path] = f"Enter a value of up to {max_length} characters."
            return None
        return value.strip()

    def number(source, key, path, *, money=True, positive=False):
        try:
            amount = parse_decimal(source.get(key), money=money)
            if positive and amount <= 0:
                raise ValueError("Enter a number greater than zero.")
            return amount
        except ValueError as error:
            errors[path] = str(error)
            return None

    normalized["po_number"] = text_field(payload, "po_number", "po_number", 100)
    normalized["vendor_name"] = text_field(payload, "vendor_name", "vendor_name", 250)
    try:
        normalized["po_date"] = parse_date(payload.get("po_date"))
    except ValueError:
        errors["po_date"] = "Enter a valid PO date."
    document_total = number(payload, "document_total", "document_total")
    if document_total is not None:
        normalized["document_total_paise"] = str(int(document_total * 100))

    items = payload.get("line_items", [])
    if not isinstance(items, list) or len(items) > 200:
        errors["line_items"] = "Provide a list of up to 200 line items."
        items = []
    elif not items:
        warnings.append("Line items not checked")

    sum_of_lines = Decimal("0")
    valid_line_totals = 0
    for index, item in enumerate(items):
        prefix = f"line_items.{index}"
        if not isinstance(item, dict):
            errors[prefix] = "Enter a line item."
            continue

        sku = text_field(item, "sku", f"{prefix}.sku", 100)
        description = text_field(item, "description", f"{prefix}.description", 500)
        quantity = number(item, "quantity", f"{prefix}.quantity", money=False, positive=True)
        unit_price = number(item, "unit_price", f"{prefix}.unit_price", positive=True)
        line_total = number(item, "line_total", f"{prefix}.line_total")
        if line_total is not None:
            sum_of_lines += line_total
            valid_line_totals += 1
        if None in (quantity, unit_price, line_total):
            continue
        if abs(quantity * unit_price - line_total) > TOLERANCE:
            errors[f"{prefix}.line_total"] = "Line total differs from quantity × unit price by more than ₹1."
        normalized["line_items"].append({
            "sku": sku,
            "description": description,
            "quantity": format(quantity, "f"),
            "unit_price_paise": str(int(unit_price * 100)),
            "line_total_paise": str(int(line_total * 100)),
        })

    if items and valid_line_totals == len(items):
        normalized["calculated_total_paise"] = str(int(sum_of_lines * 100))
        if document_total is not None and abs(sum_of_lines - document_total) > TOLERANCE:
            errors["document_total"] = "PO total differs from the sum of the line totals by more than ₹1."

    return {
        "errors": errors,
        "warnings": warnings,
        "totals": {
            "document_total_paise": normalized.get("document_total_paise"),
            "calculated_total_paise": normalized.get("calculated_total_paise"),
        },
        "normalized": None if errors else normalized,
    }
