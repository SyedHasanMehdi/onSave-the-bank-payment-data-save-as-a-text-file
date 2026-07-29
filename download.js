var FSessionId;
var CompanyCode = "020";

// Bank Payment header fields
var DocNo;
var sNarration;
var PaymentType;
var FileSerialNumber;
var sRemarks;

// Entry function – configure this name in Focus External Module on Bank Payment After Save.
function bank_payment_posting(logDetails, rowin) {
  try {
    FSessionId = logDetails.SessionId;
    CompanyCode = "020";

    Focus8WAPI.getFieldValue(
      "gettingHeaderDetails",
      ["DocNo", "Date", "CashBankAC", "sNarration", "PaymentType", "FileSerialNumber", "sRemarks"],
      Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION,
      false,
      1
    );
  } catch (err) {
    alert("Exception in bank_payment_posting: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

async function gettingHeaderDetails(response) {
  try {
    if (!response || !response.data) {
      alert("No header data returned.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    DocNo = response.data[0]?.FieldText || response.data[0]?.FieldValue;
    sNarration = response.data[3]?.FieldValue;

    var pTypeVal = response.data[4]?.FieldValue;
    var pTypeText = response.data[4]?.FieldText;
    PaymentType = "NEFT";
    if (pTypeVal === 1 || pTypeVal === "1" || (pTypeText && pTypeText.toString().toUpperCase() === "RTGS")) {
      PaymentType = "RTGS";
    } else if (pTypeVal === 2 || pTypeVal === "2" || (pTypeText && pTypeText.toString().toUpperCase() === "CHEQUE")) {
      PaymentType = "CHEQUE";
    }

    FileSerialNumber = response.data[5]?.FieldValue;
    sRemarks = response.data[6]?.FieldValue;

    if (!DocNo) {
      alert("Document number is empty.");
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    await fetchSqlData(DocNo);
  } catch (err) {
    alert("Exception in gettingHeaderDetails: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

async function fetchSqlData(docNo) {
  try {
    var query = `select hr.iDate,
details.sEMail as debitEmail,
details.sBankAccountName as debitBankAccountName,
details.sBankAccountNumber as debitBankAccountNumber,
details.sIFSCCode as debitIFSCCode,
acc1.sName as debitName,
extra.sNarration,
extra.FileSerialNumber,
extra.sRemarks,
details1.sEMail as creditEmail,
details1.sBankAccountName as creditBankAccountName,
details1.sBankAccountNumber as creditBankAccountNumber,
details1.sIFSCCode as creditIFSCCode,
acc.sName as creditName,
acc.iAccountType as creditAccountType,
dr.mAmount1,
extradr.TransactionRemarks
from tCore_Header_0 Hr
join tCore_Data_0 dr on dr.iHeaderId=hr.iHeaderId
join tCore_HeaderData4865_0 extra on dr.iHeaderId=extra.iHeaderId
join tCore_Data4865_0 extradr on extradr.iBodyId=dr.iBodyId
join mCore_Account acc on acc.iMasterId=dr.iCode
join mCore_Account acc1 on acc1.iMasterId=dr.iBookNo
join muCore_Account_Details details on details.iMasterId=dr.iBookNo
join muCore_Account_Details details1 on details1.iMasterId=dr.iCode
where iVoucherType=4865 and sVoucherNo='${docNo}'`;

    var response = await fetch("http://localhost:8000/api/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ Query: query, CompanyCode: CompanyCode }),
    });

    var json = await response.json();

    var rows = [];
    if (json.data && json.data[0] && Array.isArray(json.data[0].Table)) {
      rows = json.data[0].Table;
    } else if (Array.isArray(json.data)) {
      rows = json.data;
    }

    if (json.result === -1 || rows.length === 0) {
      alert("No records found for voucher: " + docNo);
      Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
      return;
    }

    confirmAndGenerateFile(rows);
  } catch (err) {
    alert("Exception in fetchSqlData: " + err.message);
    Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
  }
}

function confirmAndGenerateFile(data) {
  try {
    if (confirm("Do you want to generate .txt file?")) {
      generateFile(data);
    }
  } catch (err) {
    alert("Exception: " + err.message);
  }
  Focus8WAPI.continueModule(Focus8WAPI.ENUMS.MODULE_TYPE.TRANSACTION, true);
}

function generateFile(data) {
  try {
    var sep = "|";
    var vendorRows = [];
    var employeeRows = [];

    for (var i = 0; i < data.length; i++) {
      if (resolveAccountCategory(data[i]) === "Employee") {
        employeeRows.push(data[i]);
      } else {
        vendorRows.push(data[i]);
      }
    }

    if (vendorRows.length === 0 && employeeRows.length === 0) {
      alert("No rows found to generate.");
      return;
    }

    if (vendorRows.length > 0) {
      downloadFile(buildNeftRtgsFile(vendorRows, sep), "Bulk_Fund_Transfer_" + DocNo + ".txt");
    }
    if (employeeRows.length > 0) {
      downloadFile(buildSalaryFile(employeeRows, sep), "SALARY_" + DocNo + ".txt");
    }
  } catch (err) {
    alert("Exception in generateFile: " + err.message);
  }
}

function buildNeftRtgsFile(rows, sep) {
  var lines = [];
  var debit = {
    ifsc: rows[0].debitIFSCCode || "",
    accountNumber: rows[0].debitBankAccountNumber || "",
    accountName: rows[0].debitBankAccountName || "",
  };
  var fileSerial = truncate(rows[0].FileSerialNumber || FileSerialNumber || "", 6);
  var headerRemarks = truncate(rows[0].sRemarks || rows[0].sNarration || sRemarks || sNarration || "", 500);

  lines.push(["FILEHDR", "Powersol", fileSerial, "N", headerRemarks].join(sep));

  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var bene = {
      ifsc: row.creditIFSCCode || "",
      accountNumber: row.creditBankAccountNumber || "",
      accountName: row.creditBankAccountName || "",
      name: row.creditName || "",
      email: row.creditEmail || "",
    };

    lines.push([
      PaymentType === "RTGS" ? "RTGS" : "NEFT",
      truncate(debit.ifsc.replace(/\s+/g, ""), 11),
      truncate(debit.accountNumber.replace(/\s+/g, ""), 15),
      truncate(bene.ifsc.replace(/\s+/g, ""), 11),
      truncate(bene.accountNumber.replace(/\s+/g, ""), 24),
      "INR",
      Math.abs(parseFloat(row.mAmount1 || 0)).toFixed(2),
      truncate(row.TransactionRemarks || "", 140),
      truncate(bene.accountName || bene.name || "", 40),
      truncate(bene.email || "", 80),
      truncate(rows[0].sRemarks || rows[0].sNarration || sRemarks || sNarration || "", 20),
    ].join(sep));
  }

  return lines.join("\r\n");
}

function buildSalaryFile(rows, sep) {
  var lines = [];
  var debit = {
    accountNumber: rows[0].debitBankAccountNumber || "",
  };
  var fileSerial = truncate(rows[0].FileSerialNumber || FileSerialNumber || "", 6);
  var cleanDebitAcNo = truncate(debit.accountNumber.replace(/\s+/g, ""), 15);
  var netAmount = rows.reduce(function (sum, r) { return sum + Math.abs(parseFloat(r.mAmount1 || 0)); }, 0);
  var debitRemarks = truncate(rows[0].sRemarks || rows[0].sNarration || sRemarks || sNarration || "", 13);

  lines.push(["FILEHDR", "Powersol", fileSerial].join(sep));
  lines.push([firstFive(cleanDebitAcNo), cleanDebitAcNo, "INR", "DR", netAmount.toFixed(2), debitRemarks].join(sep));

  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    var empAcNo = truncate((row.creditBankAccountNumber || "").replace(/\s+/g, ""), 15);

    lines.push([
      firstFive(empAcNo),
      empAcNo,
      "INR",
      "CR",
      Math.abs(parseFloat(row.mAmount1 || 0)).toFixed(2),
      truncate(row.TransactionRemarks || "", 13),
    ].join(sep));
  }

  return lines.join("\r\n");
}

// --- Helpers ---

function resolveAccountCategory(row) {
  var accType = row.creditAccountType;
  var name = (row.creditName || "").toLowerCase();
  if (accType === 36 || name.indexOf("employee") !== -1 || name.indexOf("emp") !== -1) return "Employee";
  return "Vendor";
}

function truncate(value, maxLen) {
  if (value === undefined || value === null) return "";
  var str = value.toString();
  return str.length > maxLen ? str.substring(0, maxLen) : str;
}

function firstFive(accountNumber) {
  return (accountNumber || "").toString().substring(0, 5);
}

function downloadFile(content, filename) {
  var blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  var url = URL.createObjectURL(blob);
  var link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
