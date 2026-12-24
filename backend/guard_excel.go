package main

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
)

var columns = []string{"分类", "题型", "题目", "正确答案", "选项A", "选项B", "选项C", "选项D", "选项E", "选项F", "选项G", "选项H"}

func questionTemplate(w io.Writer) {
	z := zip.NewWriter(w)
	defer z.Close()
	for path, data := range map[string]string{
		"[Content_Types].xml":        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
		"_rels/.rels":                `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
		"xl/workbook.xml":            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="题库" sheetId="1" r:id="rId1"/></sheets></workbook>`,
		"xl/_rels/workbook.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
	} {
		f, _ := z.Create(path)
		io.WriteString(f, data)
	}
	f, _ := z.Create("xl/worksheets/sheet1.xml")
	io.WriteString(f, `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="2" width="14" customWidth="1"/><col min="3" max="3" width="45" customWidth="1"/><col min="4" max="12" width="18" customWidth="1"/></cols><sheetData>`)
	for i, row := range [][]string{columns, {"常识", "选择题", "一周有几天？", "七天", "六天", "七天", "八天"}, {"数学", "填空题", "12 × 3 等于多少？", "36"}} {
		fmt.Fprintf(f, `<row r="%d">`, i+1)
		for j, v := range row {
			fmt.Fprintf(f, `<c r="%c%d" t="inlineStr"><is><t>%s</t></is></c>`, 'A'+j, i+1, v)
		}
		io.WriteString(f, "</row>")
	}
	io.WriteString(f, "</sheetData></worksheet>")
}

type cellText struct {
	Text string   `xml:"t"`
	Runs []string `xml:"r>t"`
}

func (c cellText) value() string { return c.Text + strings.Join(c.Runs, "") }

type sheetCell struct {
	Ref     string   `xml:"r,attr"`
	Type    string   `xml:"t,attr"`
	V       string   `xml:"v"`
	Inline  cellText `xml:"is"`
	Formula *string  `xml:"f"`
}

func readQuestions(data []byte) ([]Question, error) {
	bad := errors.New("请使用下载的 Excel 模板，保留首行和列顺序，填写纯文本")
	z, e := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if e != nil || len(z.File) > 200 {
		return nil, bad
	}
	var shared []string
	var rows [][]sheetCell
	for _, f := range z.File {
		if f.Name != "xl/worksheets/sheet1.xml" && f.Name != "xl/sharedStrings.xml" {
			continue
		}
		if f.UncompressedSize64 > 4<<20 {
			return nil, bad
		}
		r, e := f.Open()
		if e != nil {
			return nil, bad
		}
		defer r.Close()
		d := xml.NewDecoder(io.LimitReader(r, 4<<20))
		for {
			t, e := d.Token()
			if e == io.EOF {
				break
			}
			if e != nil {
				return nil, bad
			}
			start, ok := t.(xml.StartElement)
			if !ok {
				continue
			}
			if start.Name.Local == "si" && f.Name == "xl/sharedStrings.xml" {
				var c cellText
				if len(shared) > 15000 || d.DecodeElement(&c, &start) != nil {
					return nil, bad
				}
				shared = append(shared, c.value())
			} else if start.Name.Local == "row" && f.Name == "xl/worksheets/sheet1.xml" {
				var row struct {
					Cells []sheetCell `xml:"c"`
				}
				if len(rows) >= 1001 || d.DecodeElement(&row, &start) != nil || len(row.Cells) > 12 {
					return nil, bad
				}
				rows = append(rows, row.Cells)
			}
		}
	}
	var bank []Question
	for i, row := range rows {
		v := make([]string, len(columns))
		for _, c := range row {
			if c.Formula != nil || len(c.Ref) < 2 || c.Ref[0] < 'A' || c.Ref[0] > 'L' || c.Ref[1] < '0' || c.Ref[1] > '9' {
				return nil, bad
			}
			val := c.V
			switch c.Type {
			case "inlineStr":
				val = c.Inline.value()
			case "s":
				k, e := strconv.Atoi(val)
				if e != nil || k < 0 || k >= len(shared) {
					return nil, bad
				}
				val = shared[k]
			case "", "n", "str":
			default:
				return nil, bad
			}
			v[c.Ref[0]-'A'] = strings.TrimSpace(val)
		}
		if i == 0 {
			for j, h := range columns {
				if v[j] != h {
					return nil, bad
				}
			}
			continue
		}
		if strings.Join(v, "") == "" {
			continue
		}
		q := Question{ID: random(10), Category: v[0], Kind: map[string]string{"选择题": "choice", "填空题": "fill"}[v[1]], Text: v[2], Answer: v[3]}
		for _, opt := range v[4:] {
			if opt != "" {
				q.Options = append(q.Options, opt)
			}
		}
		if !q.valid() {
			return nil, fmt.Errorf("第 %d 行题目无效，选择题答案需与选项文字一致", i+1)
		}
		bank = append(bank, q)
	}
	if len(bank) == 0 {
		return nil, bad
	}
	return bank, nil
}
